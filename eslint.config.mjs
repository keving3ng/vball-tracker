// Flat ESLint config. Existing violations are baselined in eslint-suppressions.json:
// fix them when you touch the code, then run `npx eslint . --prune-suppressions`.
// Never grow the baseline with `--suppress-all`; fix new violations instead.
import globals from 'globals'
import tseslint from 'typescript-eslint'
import guided from './eslint/guided-rules.mjs'

const MAX_DEPTH = 2

export default tseslint.config(
	{ ignores: ['ci/**', '.next/**', 'node_modules/**', 'data/**', 'next-env.d.ts'] },
	{ linterOptions: { reportUnusedDisableDirectives: 'error' } },
	{
		files: ['**/*.{ts,tsx,js,mjs,cjs}'],
		languageOptions: {
			parser: tseslint.parser,
			ecmaVersion: 'latest',
			sourceType: 'module',
			parserOptions: { ecmaFeatures: { jsx: true } },
			globals: { ...globals.browser, ...globals.node },
		},
		plugins: { guided },
		rules: {
			'guided/no-explicit-any': 'error',
			'guided/no-non-null-assertion': 'error',
			'guided/ban-ts-comment': 'error',
			'guided/explicit-module-boundary-types': 'error',
			'guided/no-empty': ['error', { allowEmptyCatch: false }],
			'guided/catch-must-handle': 'error',
			'guided/no-magic-numbers': [
				'error',
				{
					ignore: [-1, 0, 1],
					ignoreArrayIndexes: true,
					ignoreDefaultValues: true,
					ignoreEnums: true,
					ignoreNumericLiteralTypes: true,
					ignoreReadonlyClassProperties: true,
					ignoreTypeIndexes: true,
				},
			],
			'guided/max-depth': ['error', MAX_DEPTH],
			'guided/disable-needs-reason': 'error',
		},
	},
	{
		// CommonJS config files at the repo root.
		files: ['*.js', '*.cjs'],
		languageOptions: { sourceType: 'commonjs' },
	},
)
