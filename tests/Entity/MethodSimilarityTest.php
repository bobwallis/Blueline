<?php

namespace Blueline\Tests\Entity;

use Blueline\Entity\MethodSimilarity;
use PHPUnit\Framework\TestCase;

class MethodSimilarityTest extends TestCase
{
    private MethodSimilarity $methodSimilarity;

    protected function setUp(): void
    {
        $this->methodSimilarity = new MethodSimilarity();
    }

    public function testDefaultsAreNull()
    {
        $this->assertNull($this->methodSimilarity->getSimilarity());
        $this->assertNull($this->methodSimilarity->getOnlyDifferentOverLeadEnd());
        $this->assertNull($this->methodSimilarity->getOnlyDifferentOverHalfLead());
        $this->assertNull($this->methodSimilarity->getOnlyDifferentOverLeadEndAndHalfLead());
        $this->assertNull($this->methodSimilarity->getMethod1());
        $this->assertNull($this->methodSimilarity->getMethod2());
    }
}
