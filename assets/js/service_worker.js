/**
 * Cache document navigations by data version, with older-cache and offline fallbacks.
 *
 * Prefetch messages are limited to same-origin chromeless document pages.
 */
var version = '{$DATABASE_UPDATE}';
var legacyCacheCleanupPromise = null;
var prefetchTimeoutMs = 3000;
var pendingPrefetches = new Map();
var pageRequests = new Map();

var usablePrefetch = function( response ) {
    if ( !response || !response.ok ) {
        return false;
    }

    var contentType = response.headers.get( 'Content-Type' ) || '',
        cacheControl = response.headers.get( 'Cache-Control' ) || '',
        maxAge = /(?:^|,)\s*max-age\s*=\s*"?(\d+)"?\s*(?:,|$)/i.exec( cacheControl ),
        date = Date.parse( response.headers.get( 'Date' ) || '' ),
        ageHeader = response.headers.get( 'Age' ) || '0',
        age = Number( ageHeader );
    return /^text\/html(?:;|$)/i.test( contentType ) &&
        !/(?:^|,)\s*(?:no-store|no-cache|private)\b/i.test( cacheControl ) &&
        maxAge !== null && Number.isFinite( Number( maxAge[1] ) ) &&
        Number.isFinite( date ) && /^\d+$/.test( ageHeader ) && Number.isFinite( age ) &&
        Math.max( 0, Date.now() - date ) + age * 1000 < Number( maxAge[1] ) * 1000;
};

var startPrefetchTimeout = function( prefetch ) {
    if ( prefetch.controller && prefetch.waiters === 0 ) {
        prefetch.timeoutId = setTimeout( function() {
            prefetch.controller.abort();
        }, prefetchTimeoutMs );
    }
};

var fetchWithTimeout = function( url, prefetch ) {
    if ( typeof AbortController === 'undefined' ) {
        return fetch( url );
    }

    var controller = new AbortController();
    prefetch.controller = controller;
    startPrefetchTimeout( prefetch );

    return fetch( url, { signal: controller.signal } ).finally( function() {
        clearTimeout( prefetch.timeoutId );
        prefetch.controller = null;
    } );
};

var claimPrefetch = function( prefetch, pageRequest ) {
    if ( pageRequest.cancelled ) {
        return Promise.resolve( null );
    }

    var released = false;
    prefetch.waiters++;
    clearTimeout( prefetch.timeoutId );

    var release = function() {
        if ( released ) {
            return;
        }
        released = true;
        pageRequest.release = null;
        prefetch.waiters--;
        startPrefetchTimeout( prefetch );
    };
    pageRequest.release = release;
    return prefetch.promise.finally( release );
};

var offlineResponse = function() {
    return new Response( '<section class="text"><div class="wrap"><p class="appError">An error occurred, you may be offline. Try <a href="javascript:location.reload(true)">reloading</a>, or <a href="javascript:history.go(-1)">go back</a>.</p></div></section>', { status: 200, headers: { 'Content-Type': 'text/html; charset=UTF-8' } } );
};

var clearLegacyCaches = function( currentCacheName ) {
    if ( legacyCacheCleanupPromise ) {
        return legacyCacheCleanupPromise;
    }

    legacyCacheCleanupPromise = caches.keys().then( function( cacheNames ) {
        return Promise.all(
            cacheNames.filter( function( cacheName ) { return cacheName !== currentCacheName; } )
                .map( function( cacheName ) { return caches.delete( cacheName ); } )
        );
    } ).finally( function() {
        legacyCacheCleanupPromise = null;
    } );

    return legacyCacheCleanupPromise;
};

var matchFromLegacyCaches = function( request, currentCacheName ) {
    return caches.keys().then( function( cacheNames ) {
        return Promise.all(
            cacheNames.filter( function( cacheName ) { return cacheName !== currentCacheName; } )
                .map( function( cacheName ) {
                    return caches.open( cacheName ).then( function( cache ) {
                        return cache.match( request );
                    } );
                } )
        );
    } ).then( function( responses ) {
        return responses.find( function( response ) { return Boolean( response ); } );
    } );
};

self.addEventListener( 'install', function( event ) {
    var swScriptUrl = new URL( self.location ),
        base    = swScriptUrl.searchParams.get( 'base' ),
        currentCacheName = 'static-'+version;
    // Populate initial cache with key pages only
    event.waitUntil(
        caches.open( currentCacheName ).then( function( cache ) {
            return cache.addAll( [
                base,
                base+'?chromeless=1'
            ] );
        } )
    );
    self.skipWaiting();
} );

self.addEventListener( 'activate', function( event ) {
    event.waitUntil( clients.claim() );
} );

// Fetch URLs when requested, through a cache
self.addEventListener( 'fetch', function( event ) {
    var currentCacheName = 'static-'+version;

    if ( event.request.method !== 'GET' ) {
        return;
    }
    var requestId = event.request.headers.get( 'X-Blueline-Page-Request' );
    if ( requestId && /^[a-z0-9]+-\d+$/.test( requestId ) && event.clientId &&
        new URL( event.request.url ).origin === self.location.origin ) {
        var requestKey = event.clientId + ':' + requestId,
            pageRequest = pageRequests.get( requestKey ) || { cancelled: false, release: null },
            pendingPrefetch = pendingPrefetches.get( event.request.url );
        pageRequests.set( requestKey, pageRequest );
        var prefetchedResponse = ( pendingPrefetch && claimPrefetch( pendingPrefetch, pageRequest ) ) ||
            caches.open( currentCacheName ).then( function( cache ) {
                return cache.match( event.request.url ).then( function( response ) {
                    var pending = pendingPrefetches.get( event.request.url );
                    return usablePrefetch( response ) ? response : pending ? claimPrefetch( pending, pageRequest ) : null;
                } );
            } ).catch( function( error ) {
                console.warn( 'Could not read the page prefetch cache:', error );
                return null;
            } );
        event.respondWith(
            prefetchedResponse.then( function( response ) {
                if ( pageRequest.cancelled ) {
                    return Response.error();
                }
                return usablePrefetch( response ) ? response.clone() : fetch( event.request );
            } ).finally( function() {
                pageRequests.delete( requestKey );
            } )
        );
        return;
    }
    if ( event.request.mode !== 'navigate' && event.request.destination !== 'document' ) {
        return;
    }

    event.respondWith(
        caches.open( currentCacheName ).then( function( cache ) {
            return cache.match( event.request ).then( function( response ) {
                return response || fetch( event.request )
                    .then( function( response ) {
                        if( response.ok ) {
                            cache.put( event.request, response.clone() );
                            // Keep older pages available until the new cache has a successful copy.
                            event.waitUntil( clearLegacyCaches( currentCacheName ) );
                        }
                        return response;
                    } )
                    .catch( function() {
                        return matchFromLegacyCaches( event.request, currentCacheName ).then( function( legacyResponse ) {
                            return legacyResponse || offlineResponse();
                        } );
                    } );
            } );
        } )
    );
} );

// Prefetch URLs when requested
self.addEventListener( 'message', function( event ) {
    var swScriptUrl = new URL( self.location ),
        base    = swScriptUrl.searchParams.get( 'base' ),
        currentCacheName = 'static-'+version;

    if ( event.data && event.data.type === 'cancelPageRequest' && event.source && event.source.id &&
        typeof event.data.requestId === 'string' && /^[a-z0-9]+-\d+$/.test( event.data.requestId ) ) {
        var requestKey = event.source.id + ':' + event.data.requestId,
            pageRequest = pageRequests.get( requestKey );
        if ( pageRequest ) {
            pageRequest.cancelled = true;
            if ( pageRequest.release ) {
                pageRequest.release();
            }
        } else {
            pageRequest = { cancelled: true, release: null };
            pageRequests.set( requestKey, pageRequest );
            setTimeout( function() {
                if ( pageRequests.get( requestKey ) === pageRequest ) {
                    pageRequests.delete( requestKey );
                }
            }, 60000 );
        }
        return;
    }

    if( event.data && event.data.type === 'prefetch' ) {
        var appBaseURL = new URL( base ),
            requestedURL = new URL( event.data.url, base );

        if ( requestedURL.origin !== appBaseURL.origin ) {
            return;
        }

        requestedURL.hash = '';
        requestedURL.search += requestedURL.search ? '&chromeless=1' : '?chromeless=1';
        var url = requestedURL.href,
            prefetch = pendingPrefetches.get( url );

        if ( !prefetch ) {
            prefetch = { controller: null, timeoutId: null, waiters: 0, promise: null };
            prefetch.promise = caches.open( currentCacheName ).then( function( cache ) {
                return cache.match( url ).then( function( response ) {
                    if ( usablePrefetch( response ) ) {
                        return response;
                    }
                    return fetchWithTimeout( url, prefetch ).then( function( fetched ) {
                        if ( !usablePrefetch( fetched ) ) {
                            return null;
                        }
                        return cache.put( url, fetched.clone() ).then( function() {
                            return fetched;
                        } );
                    } );
                } );
            } ).catch( function( error ) {
                console.warn( 'Page prefetch failed:', error );
                return null;
            } ).finally( function() {
                pendingPrefetches.delete( url );
            } );
            pendingPrefetches.set( url, prefetch );
        }
        event.waitUntil( prefetch.promise );
    }
} );
