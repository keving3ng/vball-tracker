// VBALL-10: the lint gate must reject these patterns with a message that says how to fix them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ESLint } from 'eslint'

const eslint = new ESLint({ cwd: new URL('..', import.meta.url).pathname })

async function lint(code) {
	const [result] = await eslint.lintText(code, { filePath: 'src/lib/__lint_probe__.ts' })
	return result.messages
}

const rejected = [
	{ name: 'explicit any', rule: 'guided/no-explicit-any', code: 'export const f = (x: any): void => { console.log(x) }\n' },
	{ name: 'non-null assertion', rule: 'guided/no-non-null-assertion', code: 'const m = new Map<string, string>()\nconsole.log(m.get("a")!)\n' },
	{ name: '@ts-ignore', rule: 'guided/ban-ts-comment', code: '// @ts-ignore\nconsole.log(1)\n' },
	{ name: 'empty catch', rule: 'guided/no-empty', code: 'try { console.log(1) } catch {}\n' },
	{ name: 'catch that swallows the error', rule: 'guided/catch-must-handle', code: 'try { console.log(1) } catch { /* ignore */ }\n' },
	{ name: 'eslint-disable without reason', rule: 'guided/disable-needs-reason', code: '// eslint-disable-next-line guided/no-magic-numbers\nconsole.log(42)\n' },
	{ name: 'eslint-disable with reason but no ticket', rule: 'guided/disable-needs-reason', code: '// eslint-disable-next-line guided/no-magic-numbers -- HTTP status\nconsole.log(42)\n' },
	{ name: 'magic number', rule: 'guided/no-magic-numbers', code: 'console.log(42)\n' },
	{ name: 'nesting deeper than 2', rule: 'guided/max-depth', code: 'if (Math.random()) { if (Math.random()) { if (Math.random()) { console.log(1) } } }\n' },
	{ name: 'untyped export', rule: 'guided/explicit-module-boundary-types', code: 'export function f(x: number) { return x }\n' },
]

for (const { name, rule, code } of rejected) {
	test(`rejects ${name} with fix guidance`, async () => {
		const hit = (await lint(code)).find((m) => m.ruleId === rule)
		assert.ok(hit, `expected ${rule} to fire`)
		assert.match(hit.message, /Fix: \S/)
	})
}

const accepted = [
	{ name: 'catch that logs', code: 'try { console.log(1) } catch (e) { console.error(e) }\n' },
	{ name: 'catch that rethrows', code: 'try { console.log(1) } catch { throw new Error("failed") }\n' },
	{ name: 'catch that uses the error', code: 'let msg = ""\ntry { console.log(1) } catch (e) { msg = String(e) }\nconsole.log(msg)\n' },
	{ name: 'eslint-disable with reason and ticket', code: '// eslint-disable-next-line guided/no-magic-numbers -- HTTP status (VBALL-10)\nconsole.log(42)\n' },
]

for (const { name, code } of accepted) {
	test(`accepts ${name}`, async () => {
		assert.deepEqual(await lint(code), [])
	})
}
