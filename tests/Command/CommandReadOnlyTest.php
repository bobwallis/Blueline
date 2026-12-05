<?php

namespace Blueline\Tests\Command;

use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Check read-only export output without running imports.
 */
#[RunTestsInSeparateProcesses]
class CommandReadOnlyTest extends CommandTestCase
{
    public function testExportCollectionsCommandOutputsExpectedPhpShape(): void
    {
        [$exitCode, $output] = $this->executeCommandStreamed('blueline:exportCollections');

        $this->assertSame(0, $exitCode);
        $this->assertStringStartsWith("<?php\n// Collections data exported ", $output);
        $this->assertStringContainsString("\n\$collections = ", $output);
        $this->assertStringContainsString('array (', $output);
        $this->assertNoConsoleErrors($output);
    }

    public function testExportMethodExtrasCommandOutputsExpectedPhpShape(): void
    {
        [$exitCode, $output] = $this->executeCommandStreamed('blueline:exportMethodExtras');

        $this->assertSame(0, $exitCode);
        $this->assertStringStartsWith("<?php\n// Extra method data exported ", $output);
        $this->assertStringContainsString("\n\$method_extras = ", $output);
        $this->assertStringContainsString('array (', $output);
        $this->assertNoConsoleErrors($output);
    }
}
