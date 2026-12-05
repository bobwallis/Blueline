<?php

namespace Blueline\Tests\Command;

use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Exercise targeted and interactive similarity calculation against the test database.
 *
 * These tests delete and recalculate rows in `methods_similar`.
 */
#[RunTestsInSeparateProcesses]
class ZCalculateMethodSimilaritiesInteractiveTest extends CommandTestCase
{
    public function testInterruptedCalculationResumesMethodsWithExistingPairs(): void
    {
        $this->assertInterruptedCalculationResumes([]);
    }

    public function testTargetedInterruptedCalculationResumesMethodsWithExistingPairs(): void
    {
        $this->assertInterruptedCalculationResumes(['methods' => ['Incomplete', 'Known']]);
    }

    public function testTopUpUsesTheLargerLimitForAnExistingMethod(): void
    {
        $this->connection->beginTransaction();
        try {
            $this->createTemporarySimilarityTables();
            $this->dbExec(
                'INSERT INTO methods (title, stage, notationexpanded, notation, lengthoflead) VALUES (?, 8, ?, ?, 38), (?, 8, ?, ?, 40)',
                [
                    'New',
                    'x38x14x12x1258x16x12x38x14x56.78.56x14x38x12x16x1258x12x14x38x12',
                    'x38x14x12x1258x16x12x38x14x56.78.56x14x38x12x16x1258x12x14x38x12',
                    'Existing',
                    'x38x14x12x1258x16x12x38x1456x56x78x56x1456x38x12x16x1258x12x14x38x12',
                    'x38x14x12x1258x16x12x38x1456x56x78x56x1456x38x12x16x1258x12x14x38x12',
                ]
            );
            $this->dbExec("INSERT INTO methods_similar (method1_title, method2_title, similarity) VALUES ('Existing', 'Existing', 0)");

            [$exitCode, $output] = $this->executeCommand('blueline:calculateMethodSimilarities');
            $this->assertSame(0, $exitCode);
            $this->assertNoConsoleErrors($output);
            $this->assertSame(2, $this->dbCount('SELECT COUNT(*) FROM methods_similar WHERE method1_title <> method2_title AND similarity = 3.25'));
            $this->assertSame(2, $this->dbCount('SELECT COUNT(*) FROM methods_similar WHERE method1_title = method2_title'));
        } finally {
            $this->connection->rollBack();
        }
    }

    public function testCalculateMethodSimilaritiesCanTargetSpecificMethods(): void
    {
        $targetMethods = [
            'Bristol Surprise Maximus',
            'Cambridge Surprise Minor',
            'Plain Bob Doubles',
            'Little Bob Royal',
            'Stedman Cinques',
        ];

        $targetPlaceholders = implode(', ', array_fill(0, count($targetMethods), '?'));
        $availableTargetMethods = array_column(
            $this->connection->executeQuery(
                'SELECT title FROM methods WHERE title IN ('.$targetPlaceholders.') ORDER BY title ASC',
                $targetMethods
            )->fetchAllAssociative(),
            'title'
        );
        if (count($availableTargetMethods) !== count($targetMethods)) {
            $this->markTestSkipped('Expected named methods are not all available in test data.');
        }

        $this->dbExec(
            'DELETE FROM methods_similar WHERE method1_title IN ('.$targetPlaceholders.') OR method2_title IN ('.$targetPlaceholders.')',
            array_merge($targetMethods, $targetMethods)
        );

        $missingBefore = $this->dbCount(
            'SELECT COUNT(*)
               FROM methods m
               LEFT JOIN methods_similar ms ON (m.title = ms.method1_title AND m.title = ms.method2_title)
              WHERE m.title IN ('.$targetPlaceholders.')
                AND ms.method1_title IS NULL',
            $targetMethods
        );
        $this->assertSame(5, $missingBefore);

        [$exitCode, $output] = $this->executeCommand('blueline:calculateMethodSimilarities', ['methods' => $targetMethods]);

        $this->assertSame(0, $exitCode);
        $this->assertStringContainsString('Calculating similarities', $output);
        $this->assertNoConsoleErrors($output);

        $missingAfter = $this->dbCount(
            'SELECT COUNT(*)
               FROM methods m
               LEFT JOIN methods_similar ms ON (m.title = ms.method1_title AND m.title = ms.method2_title)
              WHERE m.title IN ('.$targetPlaceholders.')
                AND ms.method1_title IS NULL',
            $targetMethods
        );
        $this->assertSame(0, $missingAfter);
    }

    public function testCalculateMethodSimilaritiesCanAbortViaConfirmationPrompt(): void
    {
        // Select methods that have ONLY a self-pair entry (no cross-pair entries).
        // After we delete the self-pair, those methods will have no entries at all, so
        // the command will count them as "unprocessed" and show the confirmation prompt.
        $titles = array_column(
            $this->connection->executeQuery(
                'SELECT m.title FROM methods m
                  WHERE EXISTS (
                    SELECT 1 FROM methods_similar
                     WHERE method1_title = m.title AND method2_title = m.title
                  )
                    AND NOT EXISTS (
                    SELECT 1 FROM methods_similar
                     WHERE method1_title = m.title AND method2_title != m.title
                  )
                  ORDER BY m.title ASC LIMIT 151'
            )->fetchAllAssociative(),
            'title'
        );
        $this->assertCount(151, $titles, 'Expected at least 151 methods with only a self-pair entry in the test database for interactive-branch test');

        foreach ($titles as $title) {
            $this->dbExec('DELETE FROM methods_similar WHERE method1_title = ? AND method2_title = ?', [$title, $title]);
        }

        $missingBefore = $this->dbCount(
            'SELECT COUNT(*)
               FROM methods m
               LEFT JOIN methods_similar ms ON (m.title = ms.method1_title AND m.title = ms.method2_title)
              WHERE ms.method1_title IS NULL'
        );
        $this->assertGreaterThanOrEqual(151, $missingBefore);

        [$exitCode, $output] = $this->executeCommand('blueline:calculateMethodSimilarities', [], ['n']);

        $this->assertSame(0, $exitCode);
        $this->assertStringContainsString('Continue calculating similarities?', $output);
        $this->assertNoConsoleErrors($output);

        $missingAfter = $this->dbCount(
            'SELECT COUNT(*)
               FROM methods m
               LEFT JOIN methods_similar ms ON (m.title = ms.method1_title AND m.title = ms.method2_title)
              WHERE ms.method1_title IS NULL'
        );
        $this->assertSame($missingBefore, $missingAfter, 'Expected no similarity recalculation after answering no to confirmation prompt');

        foreach ($titles as $title) {
            $exists = $this->dbCount('SELECT COUNT(*) FROM methods_similar WHERE method1_title = ? AND method2_title = ?', [$title, $title]);
            if (0 === $exists) {
                $this->dbExec(
                    'INSERT INTO methods_similar (method1_title, method2_title, similarity) VALUES (?, ?, 0)',
                    [$title, $title]
                );
            }
        }
    }

    private function assertInterruptedCalculationResumes(array $arguments): void
    {
        $this->connection->beginTransaction();
        try {
            $this->createTemporarySimilarityTables();
            $this->dbExec(
                "INSERT INTO methods (title, stage, notationexpanded, notation, lengthoflead) VALUES
                        ('Incomplete', 6, 'x16x16', 'x16x16', 4),
                        ('Known', 6, 'x16x16', 'x16x16', 4),
                        ('New', 6, 'x16x16', 'x16x16', 4)"
            );
            $this->dbExec(
                "INSERT INTO methods_similar (method1_title, method2_title, similarity) VALUES
                        ('Incomplete', 'Known', 0.5),
                        ('Known', 'Incomplete', 0.5),
                        ('Known', 'Known', 0),
                        ('New', 'New', 0)"
            );

            [$exitCode, $output] = $this->executeCommand('blueline:calculateMethodSimilarities', $arguments);
            $this->assertSame(0, $exitCode);
            $this->assertNoConsoleErrors($output);
            $this->assertSame(7, $this->dbCount('SELECT COUNT(*) FROM methods_similar'));
            $this->assertSame(1, $this->dbCount("SELECT COUNT(*) FROM methods_similar WHERE method1_title = 'Incomplete' AND method2_title = 'Incomplete'"));
            $this->assertSame(2, $this->dbCount("SELECT COUNT(*) FROM methods_similar WHERE (method1_title = 'Incomplete' AND method2_title = 'New') OR (method1_title = 'New' AND method2_title = 'Incomplete')"));
            $this->assertSame(2, $this->dbCount("SELECT COUNT(*) FROM methods_similar WHERE ((method1_title = 'Incomplete' AND method2_title = 'Known') OR (method1_title = 'Known' AND method2_title = 'Incomplete')) AND similarity = 0.5"));

            [$exitCode, $output] = $this->executeCommand('blueline:calculateMethodSimilarities', $arguments);
            $this->assertSame(0, $exitCode);
            $this->assertNoConsoleErrors($output);
            $this->assertSame(7, $this->dbCount('SELECT COUNT(*) FROM methods_similar'));
        } finally {
            $this->connection->rollBack();
        }
    }

    private function createTemporarySimilarityTables(): void
    {
        $this->dbExec(
            'CREATE TEMPORARY TABLE methods (
                title TEXT PRIMARY KEY,
                stage INTEGER NOT NULL,
                notationexpanded TEXT NOT NULL,
                notation TEXT NOT NULL,
                lengthoflead INTEGER NOT NULL
            ) ON COMMIT DROP'
        );
        $this->dbExec(
            'CREATE TEMPORARY TABLE methods_similar (
                method1_title TEXT NOT NULL,
                method2_title TEXT NOT NULL,
                similarity DOUBLE PRECISION,
                onlydifferentoverleadend BOOLEAN,
                onlydifferentoverhalflead BOOLEAN,
                onlydifferentoverleadendandhalflead BOOLEAN,
                PRIMARY KEY (method1_title, method2_title)
            ) ON COMMIT DROP'
        );
    }
}
