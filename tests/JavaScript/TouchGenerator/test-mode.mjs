import test from 'node:test';

export const deepTest = process.env.BLUELINE_RUN_DEEP_TOUCH_TESTS === '1' ? test : test.skip;
