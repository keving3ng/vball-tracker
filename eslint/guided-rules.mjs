// Local ESLint plugin: house rules whose messages tell you how to fix the problem.
//
// Upstream rules are re-exported under `guided/<name>` with a "Fix:" sentence appended
// to every message. Two rules have no upstream equivalent and are written here:
// `catch-must-handle` and `disable-needs-reason`.
import { builtinRules as coreRules } from 'eslint/use-at-your-own-risk'
import tseslint from 'typescript-eslint'

const tsRules = tseslint.plugin.rules

const TICKET_ID = /\b[A-Z][A-Z0-9]+-\d+\b/

/** Copies `rule` with `fix` appended to every message, so the report says what to do. */
function guided(rule, fix) {
	const messages = Object.fromEntries(
		Object.entries(rule.meta.messages).map(([id, text]) => [id, `${text} Fix: ${fix}`]),
	)
	return { ...rule, meta: { ...rule.meta, messages } }
}

const GUIDANCE = {
	'no-explicit-any': [tsRules, 'use a concrete type, a generic, or `unknown` and narrow it.'],
	'no-non-null-assertion': [tsRules, 'handle the null/undefined case (guard, `??` default, or throw a descriptive error) instead of `!`.'],
	'ban-ts-comment': [tsRules, 'fix the type error. If unavoidable, use `// @ts-expect-error <why>` (never @ts-ignore/@ts-nocheck).'],
	'explicit-module-boundary-types': [tsRules, 'annotate the parameter and return types of this exported function.'],
	'no-magic-numbers': [tsRules, 'move the number into a named `const` (e.g. `const MAX_GUESTS = 16`) and use that.'],
	'no-empty': [coreRules, 'put code in the block or delete it; an empty catch must log (`console.error(...)`) or rethrow the error.'],
	'max-depth': [coreRules, 'extract the inner block into a helper function or use early returns/`continue`.'],
}

const rules = Object.fromEntries(
	Object.entries(GUIDANCE).map(([name, [source, fix]]) => {
		const rule = source instanceof Map ? source.get(name) : source[name]
		if (!rule) throw new Error(`guided-rules: unknown upstream rule ${name}`)
		return [name, guided(rule, fix)]
	}),
)

/** True if `node` (an AST subtree) contains a throw, a console.* call, or a use of `errorName`. */
function handlesError(node, errorName) {
	let handled = false
	const visit = (n) => {
		if (handled || !n || typeof n.type !== 'string') return
		if (n.type === 'ThrowStatement') handled = true
		else if (n.type === 'MemberExpression' && n.object.type === 'Identifier' && n.object.name === 'console') handled = true
		else if (errorName && n.type === 'Identifier' && n.name === errorName) handled = true
		if (handled) return
		for (const [key, value] of Object.entries(n)) {
			if (key === 'parent') continue
			if (Array.isArray(value)) value.forEach(visit)
			else if (value && typeof value === 'object') visit(value)
		}
	}
	visit(node)
	return handled
}

rules['catch-must-handle'] = {
	meta: {
		type: 'problem',
		docs: { description: 'Catch blocks must log or rethrow the error instead of silently swallowing it.' },
		schema: [],
		messages: {
			swallowed:
				'This catch block swallows the error. Fix: log it (`console.error(...)`), use the caught error (e.g. show/return its message), or rethrow it.',
		},
	},
	create(context) {
		return {
			CatchClause(node) {
				const errorName = node.param && node.param.type === 'Identifier' ? node.param.name : null
				if (!handlesError(node.body, errorName)) context.report({ node, messageId: 'swallowed' })
			},
		}
	},
}

rules['disable-needs-reason'] = {
	meta: {
		type: 'problem',
		docs: { description: 'eslint-disable comments must give a reason and a ticket id.' },
		schema: [],
		messages: {
			missing:
				'eslint-disable without a reason and ticket id. Fix: append ` -- <why this is safe> (<TICKET-123>)`, e.g. `// eslint-disable-next-line guided/no-magic-numbers -- HTTP status (VBALL-10)`.',
		},
	},
	create(context) {
		return {
			Program() {
				for (const comment of context.sourceCode.getAllComments()) {
					const text = comment.value.trim()
					if (!/^eslint-disable(-next-line|-line)?\b/.test(text)) continue
					const [, reason = ''] = text.split(/\s--\s/)
					const description = reason.replace(TICKET_ID, '').replace(/[()\s[\]]/g, '')
					if (!TICKET_ID.test(reason) || description.length === 0) {
						context.report({ loc: comment.loc, messageId: 'missing' })
					}
				}
			},
		}
	},
}

export default { meta: { name: 'guided' }, rules }
