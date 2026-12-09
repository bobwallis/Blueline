function isPlainObject (value) {
	return Object.prototype.toString.call(value) === '[object Object]';
}

function cloneValue (value) {
	if (value === null || typeof value !== 'object') {
		return value;
	}

	return structuredClone(value);
}

function mergeArray (target, source) {
	// Merge arrays by index; entries not supplied by the source remain in the cloned target.
	var destination = Array.isArray(target) ? target.slice() : [];

	source.forEach(function (item, index) {
		if (typeof destination[index] === 'undefined') {
			destination[index] = cloneValue(item);
		} else if (Array.isArray(item) && Array.isArray(destination[index])) {
			destination[index] = mergeArray(destination[index], item);
		} else if (isPlainObject(item) && isPlainObject(destination[index])) {
			destination[index] = mergeObject(destination[index], item);
		} else {
			destination[index] = cloneValue(item);
		}
	});

	return destination;
}

function mergeObject (target, source) {
	// The target is already deep-cloned. Copy changed branches to preserve aliases
	// in untouched branches without cloning their entire subtrees again.
	var destination = isPlainObject(target) ? { ...target } : {};

	Object.keys(source).forEach(function (key) {
		// Avoid keys with special prototype semantics when copying into a plain object.
		if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
			return;
		}

		var sourceValue = source[key];
		var targetValue = destination[key];

		if (Array.isArray(sourceValue)) {
			destination[key] = mergeArray(targetValue, sourceValue);
		} else if (isPlainObject(sourceValue)) {
			destination[key] = mergeObject(targetValue, sourceValue);
		} else {
			destination[key] = sourceValue;
		}
	});

	return destination;
}

/**
 * Recursively merge plain objects, merge arrays by index and replace scalar values.
 */
function mergeDeep (target, source) {
	if (Array.isArray(source)) {
		return mergeArray(Array.isArray(target) ? structuredClone(target) : [], source);
	}

	if (!isPlainObject(source)) {
		return source;
	}

	return mergeObject(isPlainObject(target) ? structuredClone(target) : {}, source);
}

function mergeAll (values) {
	if (!Array.isArray(values)) {
		throw new Error('first argument should be an array');
	}

	return values.reduce(function (previousValue, currentValue) {
		return mergeDeep(previousValue, currentValue);
	}, {});
}

export { mergeDeep, mergeAll };
