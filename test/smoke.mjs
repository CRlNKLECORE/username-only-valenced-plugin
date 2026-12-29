import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'

const ZWSP = '\u200b'

const alice = {
	id: '1',
	username: 'alice123',
	globalName: 'Alice',
	discriminator: '0',
}
const bob = {
	id: '2',
	username: 'bob9000',
	globalName: 'Bob',
	discriminator: '0',
}
const cat = {
	id: '3',
	username: 'catperson',
	globalName: null,
	discriminator: '0',
}
const kernel = {
	id: '4',
	username: 'kernelpanic',
	globalName: null,
	discriminator: '0',
}
const webhook = {
	id: '5',
	username: 'Deploy Hook',
	globalName: null,
	bot: true,
	discriminator: '0000',
}

const users = new Map(
	[alice, bob, cat, kernel, webhook].map(user => [user.id, user]),
)
const friendNicknames = new Map([['3', 'Sarah']])
const guildNicknames = new Map([
	['1', 'The Queen'],
	['2', '👑'],
	['3', 'ユニコード'],
])

const Stores = {
	UserStore: { getUser: id => users.get(id) },
	GuildMemberStore: {
		getNick: (_guildId, userId) => guildNicknames.get(userId),
		getMember: (_guildId, userId) => ({ nick: guildNicknames.get(userId) }),
	},
	RelationshipStore: { getNickname: userId => friendNicknames.get(userId) },
	TypingStore: { getTypingUsers: () => ({ 1: Date.now() }) },
}

const usernameUtils = {
	getGlobalName: user => user.globalName ?? user.username,
	getFormattedName: user => user.globalName ?? user.username,
	getName: user => user.globalName ?? user.username,
	useName: user => user.globalName ?? user.username,
	getUserTag: user => user.globalName ?? user.username,
	useUserTag: user => user.globalName ?? user.username,
}
const memberNames = {
	getMemberDisplayName: member =>
		member.nick ?? member.user.globalName ?? member.user.username,
	useMemberDisplayName: member =>
		member.nick ?? member.user.globalName ?? member.user.username,
}
const userDisplayNames = {
	getUserDisplayName: user =>
		friendNicknames.get(user.id) ?? user.globalName ?? user.username,
	useUserDisplayName: user =>
		friendNicknames.get(user.id) ?? user.globalName ?? user.username,
}
const nameForUser = {
	getNameForUser: user => user.globalName ?? user.username,
	useNameForUser: user => user.globalName ?? user.username,
}

const element = children => ({ $$typeof: 'test.element', props: { children } })
const makeNamedComponent = name => {
	const fn = props =>
		element(
			props.text ?? props.name ?? props.user?.globalName ?? props.user?.username,
		)
	Object.defineProperty(fn, 'name', { value: name })
	return { default: fn }
}

const componentModules = new Map()
for (const name of [
	'MessageHeader',
	'MessageAuthor',
	'MessageUsername',
	'ReferencedMessage',
	'ReplyPreview',
	'UserRow',
	'MemberRow',
	'MemberListItem',
	'HeaderName',
	'UserProfileCard',
	'UserProfileActionSheet',
	'ForumPostTypingUsers',
	'UserMention',
	'RemixingUserMention',
	'UserMentionWithAvatarAndTagStyle',
	'UserMentionWithCardStyle',
	'UserMentionWithTextBackgroundStyle',
	'MentionableSelectComponentActionSheet',
	'LaunchPadSearchResultUser',
	'VoiceUser',
]) {
	componentModules.set(name, makeNamedComponent(name))
}

// Simulate React.memo component loaded by imported file path (like Discord's TypingIndicator.tsx)
const memoTypingComponent = {
	default: {
		$$typeof: Symbol.for('react.memo'),
		type: () => element('The Queen is typing...'),
	},
}

class RowManager {
	generate(row) {
		return {
			type: 1,
			message: {
				authorId: row.message.author.id,
				username:
					row.message.nick ??
					row.message.author.globalName ??
					row.message.author.username,
				referencedMessage: row.message.referencedMessage
					? {
							message: {
								authorId: row.message.referencedMessage.author.id,
								username: `@${row.message.referencedMessage.nick}`,
							},
						}
					: undefined,
			},
		}
	}
}

const allModules = [
	RowManager,
	usernameUtils,
	memberNames,
	userDisplayNames,
	nameForUser,
	...componentModules.values(),
]

const importedPathModules = new Map([
	['modules/chat/native/TypingIndicator.tsx', memoTypingComponent],
])
const importedPathListeners = new Map()

const filters = {
	withName: name => mod => mod?.name === name,
	withProps: (...props) => mod =>
		mod != null &&
		(typeof mod === 'object' || typeof mod === 'function') &&
		props.every(p => p in mod),
	withDefaultExport: inner => mod =>
		mod != null &&
		typeof mod === 'object' &&
		'default' in mod &&
		inner(mod.default),
}

const finders = {
	getModules(filter, cb) {
		for (const mod of allModules) {
			if (filter(mod)) cb(mod)
		}
		return () => {}
	},
	filters,
}

const importedFinders = {
	getModuleWithImportedPath(path, cb) {
		if (importedPathModules.has(path)) {
			cb(importedPathModules.get(path))
			return () => {}
		}
		const listeners = importedPathListeners.get(path) ?? new Set()
		listeners.add(cb)
		importedPathListeners.set(path, listeners)
		return () => listeners.delete(cb)
	},
}

const patcher = {
	instead(parent, key, hook) {
		const original = parent[key]
		parent[key] = function (...args) {
			return hook.call(this, args, original)
		}
		return () => {
			parent[key] = original
		}
	},
}

const React = {
	isValidElement: value => value?.$$typeof === 'test.element',
	cloneElement: (value, props) => ({ ...value, props }),
}

const valenced = {
	discord: {
		flux: { Stores },
		utils: { modules: { finders: importedFinders } },
	},
	modules: { finders },
	patcher,
	react: { React },
}

// Verify packaged ZIP contains valid manifest.json and index.js
const zipBytes = await readFile('build/dist/lsattar.username-only@1.0.0.zip')
const entries = unzipSync(new Uint8Array(zipBytes))
assert.ok(entries['manifest.json'], 'ZIP must include manifest.json')
assert.ok(entries['index.js'], 'ZIP must include index.js')
const manifest = JSON.parse(Buffer.from(entries['manifest.json']).toString('utf8'))
assert.equal(manifest.format, 1)
assert.equal(manifest.id, 'lsattar.username-only')
assert.equal(manifest.dist.script, 'index.js')

const script = Buffer.from(entries['index.js']).toString('utf8')

// Execute using Valenced's exact script loader contract (lib/plugins/src/_internal/script.ts)
const opts = new Function(
	'valenced',
	'plugin',
	`return ${script}\n//# sourceURL=Valenced:Plugin:${manifest.id}`,
)(valenced, o => o)?.default

assert.equal(typeof opts?.start, 'function', 'plugin must export start()')
assert.equal(typeof opts?.stop, 'function', 'plugin must export stop()')

const originalGetName = usernameUtils.getName
const cleanups = []
let reloadRequested = false
const pluginHandle = {
	startedLate: false,
	requireReload() {
		reloadRequested = true
	},
}

opts.start({
	cleanup: (...fns) => cleanups.push(...fns),
	plugin: pluginHandle,
})

assert.equal(reloadRequested, false, 'normal boot does not require reload')

// Resolver tests
assert.equal(usernameUtils.getName(alice), 'alice123', 'global name')
assert.equal(usernameUtils.getName(kernel), 'kernelpanic', 'no alternate name')
assert.equal(usernameUtils.getName(webhook), 'Deploy Hook', 'webhook untouched')
assert.equal(userDisplayNames.getUserDisplayName(cat), 'catperson', 'friend nickname')
assert.equal(
	memberNames.getMemberDisplayName({ user: alice, nick: 'The Queen' }),
	'alice123',
	'server nickname',
)
assert.equal(
	memberNames.getMemberDisplayName({ user: bob, nick: '👑' }),
	'bob9000',
	'emoji nickname',
)
assert.equal(
	memberNames.getMemberDisplayName({ user: cat, nick: 'ユニコード' }),
	'catperson',
	'Unicode nickname',
)

// RowManager tests (modern row.type === 1 + reply + webhook)
const renderedMessage = new RowManager().generate({
	rowType: 1,
	message: {
		author: alice,
		nick: 'The Queen',
		referencedMessage: { author: cat, nick: 'Sarah' },
	},
})
assert.equal(
	renderedMessage.message.username,
	`${ZWSP}alice123`,
	'chat message author',
)
assert.equal(
	renderedMessage.message.referencedMessage.message.username,
	`@${ZWSP}catperson`,
	'row reply author',
)

const webhookMessage = new RowManager().generate({
	rowType: 1,
	message: { author: webhook, nick: 'Deploy Hook' },
})
assert.equal(
	webhookMessage.message.username,
	'Deploy Hook',
	'webhook message author untouched',
)

// Component tests
assert.equal(
	componentModules
		.get('UserRow')
		.default({ user: alice, guildId: 'guild', name: 'The Queen' }).props
		.children,
	'alice123',
	'member/user row',
)
assert.equal(
	componentModules
		.get('ReplyPreview')
		.default({ message: { author: bob }, text: 'Bob' }).props.children,
	'bob9000',
	'reply preview',
)
assert.equal(
	componentModules
		.get('UserMention')
		.default({ user: cat, text: '@Sarah' }).props.children,
	'@catperson',
	'rendered mention',
)

// React.memo component discovered by imported path
assert.equal(
	memoTypingComponent.default.type({
		channel: { id: 'channel', guild_id: 'guild', type: 0 },
	}).props.children,
	'alice123 is typing...',
	'memo TypingIndicator via imported path',
)

// Lazy imported-path module arriving after start()
const lazyVoiceUser = {
	default: props => element(props.nick),
}
for (const listener of importedPathListeners.get(
	'modules/guild_sidebar/native/VoiceUser.tsx',
) ?? []) {
	listener(lazyVoiceUser)
}
assert.equal(
	lazyVoiceUser.default({ user: alice, guildId: 'guild', nick: 'The Queen' })
		.props.children,
	'alice123',
	'lazy imported-path component',
)

// Clean stop & re-enable test
opts.stop({ plugin: pluginHandle })
for (const fn of cleanups.splice(0).reverse()) fn()
assert.equal(usernameUtils.getName, originalGetName, 'clean unpatch on stop')
assert.equal(reloadRequested, true, 'stop requests reload to clear cached rows')

// Re-enabling in the same session should re-patch cleanly
opts.start({
	cleanup: (...fns) => cleanups.push(...fns),
	plugin: { startedLate: true, requireReload() {} },
})
assert.equal(
	usernameUtils.getName(alice),
	'alice123',
	're-enable cleanly re-patches',
)
for (const fn of cleanups.splice(0).reverse()) fn()

console.log('Valenced UsernameOnly smoke tests passed')
