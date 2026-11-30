<?php

namespace Blueline\Tests\Command;

use Blueline\Command\CalculateMethodSimilaritiesCommand;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Result;
use Doctrine\DBAL\Statement;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

class CalculateMethodSimilaritiesCommandTest extends TestCase
{
    public function testFailedMethodIsRetriedAsAComparisonWithoutReusingFailedWrites(): void
    {
        $methods = [
            ['title' => 'First', 'stage' => 6, 'notationExpanded' => 'x16x16', 'lengthOfLead' => 4],
            ['title' => 'Second', 'stage' => 6, 'notationExpanded' => 'x16x16', 'lengthOfLead' => 4],
        ];
        $attempts = 0;
        [$output, $inserts] = $this->executeComparisons(
            $methods,
            [[$methods[1]], [$methods[0]]],
            static function () use (&$attempts): void {
                if (1 === ++$attempts) {
                    throw new \RuntimeException('Simulated insert failure');
                }
            }
        );

        $this->assertStringContainsString('Simulated insert failure', $output);
        $this->assertSame([
            ['Second', 'First', 0.0, 'First', 'Second', 0.0, 'Second', 'Second', 0.0],
        ], $inserts);
    }

    public function testCachedNotationDoesNotLeakAcrossStages(): void
    {
        $methods = [
            ['title' => 'First', 'stage' => 6, 'notationExpanded' => 'x16x16', 'lengthOfLead' => 4],
            ['title' => 'Second', 'stage' => 8, 'notationExpanded' => 'x16x16', 'lengthOfLead' => 4],
        ];
        [$output, $inserts] = $this->executeComparisons($methods, [
            [['title' => 'First comparison', 'notationExpanded' => 'x16x16', 'lengthOfLead' => 4]],
            [['title' => 'Second comparison', 'notationExpanded' => 'x16x16', 'lengthOfLead' => 4]],
        ]);

        $this->assertStringNotContainsString('Failed to', $output);
        $this->assertSame([
            ['First', 'First comparison', 0.0, 'First comparison', 'First', 0.0, 'First', 'First', 0.0],
            ['Second', 'Second comparison', 0.0, 'Second comparison', 'Second', 0.0, 'Second', 'Second', 0.0],
        ], $inserts);
    }

    private function executeComparisons(array $methods, array $comparisons, ?\Closure $beforeInsert = null): array
    {
        $methodResult = $this->createStub(Result::class);
        $methodResult->method('fetchAllAssociative')->willReturn($methods);
        $emptyResult = $this->createStub(Result::class);
        $emptyResult->method('fetchAllAssociative')->willReturn([]);
        $comparisonResults = [];
        foreach ($comparisons as $rows) {
            $result = $this->createStub(Result::class);
            $result->method('fetchAllAssociative')->willReturn($rows);
            $comparisonResults[] = $result;
        }

        $comparisonStatement = $this->createStub(Statement::class);
        $comparisonStatement->method('executeQuery')->willReturn(...$comparisonResults);
        $insertStatement = $this->createStub(Statement::class);
        $parameters = [];
        $inserts = [];
        $insertStatement->method('bindValue')->willReturnCallback(static function ($position, $value) use (&$parameters): void {
            $parameters[$position] = $value;
        });
        $insertStatement->method('executeStatement')->willReturnCallback(static function () use (&$parameters, &$inserts, $beforeInsert): int {
            $beforeInsert?->__invoke();
            $inserts[] = array_values($parameters);
            $parameters = [];

            return 3;
        });
        $flagStatement = $this->createStub(Statement::class);
        $connection = $this->createStub(Connection::class);
        $connection->method('executeQuery')->willReturn($methodResult, $emptyResult, $emptyResult, $emptyResult);
        $connection->method('prepare')->willReturnCallback(static function (string $sql) use ($comparisonStatement, $insertStatement, $flagStatement): Statement {
            if (str_starts_with($sql, 'SELECT title')) {
                return $comparisonStatement;
            }
            if (str_contains($sql, '(method1_title, method2_title, similarity)')) {
                return $insertStatement;
            }

            return $flagStatement;
        });
        $connection->method('transactional')->willReturnCallback(static fn (\Closure $callback) => $callback());

        $tester = new CommandTester(new CalculateMethodSimilaritiesCommand($connection));
        $this->assertSame(0, $tester->execute([]));

        return [$tester->getDisplay(), $inserts];
    }
}
