import nodeConfig from '@concert-crawl/config/eslint-node';

export default [
  { ignores: ['dist/**', '**/*.test.ts'] },
  ...nodeConfig,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          // Without a hook, zValidator's 400 body is whatever the ZodError
          // serialises to, which on Zod 4 drops the issue list the web reads.
          selector:
            "CallExpression[callee.name='zValidator'][arguments.length<3]",
          message:
            'Pass validationHook (lib/validator.ts) or a custom hook as the third argument to zValidator.',
        },
      ],
      // Lane 9d finding 5: clerkMiddleware() verifies on every call, so two
      // routers on one mount verified one token twice. Routes use clerkAuth
      // (middleware/auth.ts), which verifies once per request.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@hono/clerk-auth',
              importNames: ['clerkMiddleware'],
              message:
                'Use clerkAuth from middleware/auth.ts: it verifies once per request.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/middleware/auth.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
];
