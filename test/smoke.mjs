import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'

const ZWSP = '\u200b'

class User {
	constructor(data) {
		Object.assign(this, data)
	}
	getAvatarURL() {
		return `https://cdn.discordapp.com/avatars/${this.id}/${this.avatar}.png`
	}
}

const alice = new User({
	id: '1',
	username: 'alice123',
	globalName: 'Alice',
	global_name: 'Alice',
	avatar: 'a1',
	discriminator: '0',
})
const bob = new User({
	id: '2',
	username: 'bob9000',
	globalName: 'Bob',
	global_name: 'Bob',
	avatar: 'b2',
	discriminator: '0',
})
const cat = new User({
	id: '3',
	username: 'catperson',
	globalName: null,
	avatar: 'c3',
	discriminator: '0',
})
const kernel = new User({
	id: '4',
	username: 'kernelpanic',
	globalName: null,
	avatar: 'k4',
	discriminator: '0',
})
const webhook = new User({
	id: '5',
	username: 'Deploy Hook',
	globalName: 'Deploy Hook Global',
	bot: true,
	discriminator: '0000',
})

const usersMap = {
	1: alice,
	2: bob,
	3: cat,
	4: kernel,
	5: webhook,
}
const friendNicknames = new Map([['3', 'Sarah']])
const guildMembers = new Map([
	['1', { userId: '1', nick: 'The Queen', colorString: '#ff0000' }],
	['2', { userId: '2', nick: '👑', colorString: '#00ff00' }],
	['3', { userId: '3', nick: 'ユニコード', colorString: '#0000ff' }],
])

const Stores = {
	UserStore: {
		getUser: id => usersMap[id],
		getCurrentUser: () => alice,
		getUsers: () => usersMap,
	},
	GuildMemberStore: {
		getNick: (_guildId, userId) => guildMembers.get(userId)?.nick ?? null,
		getNicknames: () => ({ 1: 'The Queen', 2: '👑', 3: 'ユニコード' }),
		getMember: (_guildId, userId) => guildMembers.get(userId),
		getTrueMember: (_guildId, userId) => guildMembers.get(userId),
		getMembers: () => [...guildMembers.values()],
	},
	RelationshipStore: {
		getNickname: userId => friendNicknames.get(userId) ?? null,
		getNicknames: () => ({ 3: 'Sarah' }),
	},
	TypingStore: { getTypingUsers: () => ({ 1: Date.now() }) },
}

const fluxHandlers = new Map()
const onFluxEventDispatched = (type, fn) => {
	const set = fluxHandlers.get(type) ?? new Set()
	set.add(fn)
	fluxHandlers.set(type, set)
	return () => set.delete(fn)
}
const dispatchFlux = (type, payload) => {
	let current = { type, ...payload }
	for (const fn of fluxHandlers.get(type) ?? []) {
		current = fn(current) ?? current
	}
	return current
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
const authorUtils = {
	getMessageAuthor: msg => ({
		nick: guildMembers.get(msg.author.id)?.nick ?? msg.author.globalName ?? msg.author.username,
		colorString: '#ff0000',
	}),
	useMessageAuthor: msg => ({
		nick: guildMembers.get(msg.author.id)?.nick ?? msg.author.globalName ?? msg.author.username,
		colorString: '#ff0000',
	}),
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
	'SimplifiedUserProfileContent',
	'UserProfileHeader',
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
				content: row.message.content ?? [
					{ type: 'text', content: 'hi ' },
					{
						type: 'mention',
						userId: '2',
						content: [{ type: 'text', content: '@👑' }],
					},
				],
				referencedMessage: row.message.referencedMessage
					? {
							message: {
								authorId: row.message.referencedMessage.author.id,
								username: `@${row.message.referencedMessage.nick}`,
								content: [
									{
										type: 'mention',
										userId: '3',
										content: [{ type: 'text', content: '@Sarah' }],
									},
								],
							},
						}
					: undefined,
			},
		}
	}
}

class ChatManager {
	createRow(row) {
		return row
	}
	updateRows(rows) {
		return rows
	}
}

const rowDataModule = {
	generateMessageRowData(row) {
		return {
			message: {
				authorId: row.message.author.id,
				username: row.message.nick ?? row.message.author.username,
			},
		}
	},
}

const allModules = [
	RowManager,
	ChatManager,
	rowDataModule,
	usernameUtils,
	memberNames,
	userDisplayNames,
	nameForUser,
	authorUtils,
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
	before(parent, key, hook) {
		const original = parent[key]
		parent[key] = function (...args) {
			const nextArgs = hook(args) ?? args
			return original.apply(this, nextArgs)
		}
		return () => {
			parent[key] = original
		}
	},
	after(parent, key, hook) {
		const original = parent[key]
		parent[key] = function (...args) {
			const res = original.apply(this, args)
			return hook(res)
		}
		return () => {
			parent[key] = original
		}
	},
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
	components: { Page: () => null, TableRowAssetIcon: () => null },
	discord: {
		actions: { ToastActionCreators: { open: () => {} } },
		design: { Design: {} },
		flux: {
			Stores,
			getStore: (name, cb) => {
				if (Stores[name]) cb(Stores[name])
				return () => {}
			},
			onFluxEventDispatched,
		},
		utils: { modules: { finders: importedFinders } },
	},
	externals: { ReactNativeClipboard: { Clipboard: { setString: () => {} } } },
	modules: {
		finders,
		native: { app: { reloadApp: () => {} } },
	},
	patcher,
	react: {
		React,
		ReactNative: { ScrollView: () => null },
		ReactJSXRuntime: { jsx: () => null, jsxs: () => null },
	},
}

const manifestSource = JSON.parse(
	await readFile('plugins/username-only/manifest.json', 'utf8'),
)
const zipPath = `build/dist/${manifestSource.id}@${manifestSource.version}.zip`
const zipBytes = await readFile(zipPath)
const entries = unzipSync(new Uint8Array(zipBytes))
assert.ok(entries['manifest.json'], 'ZIP must include manifest.json')
assert.ok(entries['index.js'], 'ZIP must include index.js')
const manifest = JSON.parse(Buffer.from(entries['manifest.json']).toString('utf8'))
assert.equal(manifest.format, 1)
assert.equal(manifest.id, 'lsattar.username-only')
assert.equal(manifest.version, '1.2.0')
assert.equal(manifest.dist.script, 'index.js')

const script = Buffer.from(entries['index.js']).toString('utf8')

const opts = new Function(
	'valenced',
	'plugin',
	`return ${script}\n//# sourceURL=Valenced:Plugin:${manifest.id}`,
)(valenced, o => o)?.default

assert.equal(typeof opts?.start, 'function', 'plugin must export start()')
assert.equal(typeof opts?.stop, 'function', 'plugin must export stop()')
assert.equal(typeof opts?.SettingsComponent, 'function', 'plugin must export SettingsComponent')

const originalGetName = usernameUtils.getName
const originalGetNick = Stores.GuildMemberStore.getNick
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

// Layer 1: Store-level elimination + referential stability + prototype preservation
assert.equal(Stores.GuildMemberStore.getNick('g1', '1'), null, 'server nick removed')
assert.deepEqual(Stores.GuildMemberStore.getNicknames('g1'), {}, 'server nicknames map empty')
const m1a = Stores.GuildMemberStore.getMember('g1', '1')
const m1b = Stores.GuildMemberStore.getMember('g1', '1')
assert.equal(m1a.nick, null, 'getMember nick stripped')
assert.equal(m1a.colorString, '#ff0000', 'getMember color preserved')
assert.equal(m1a, m1b, 'getMember referentially stable')
assert.equal(Stores.GuildMemberStore.getMembers('g1')[0].nick, null, 'getMembers nick stripped')

assert.equal(Stores.RelationshipStore.getNickname('3'), null, 'friend nick removed')
assert.deepEqual(Stores.RelationshipStore.getNicknames(), {}, 'friend nicknames map empty')

const u1a = Stores.UserStore.getUser('1')
const u1b = Stores.UserStore.getUser('1')
assert.equal(u1a.globalName, null, 'UserStore globalName stripped')
assert.equal(u1a.global_name, null, 'UserStore global_name stripped')
assert.equal(u1a.username, 'alice123', 'UserStore username intact')
assert.equal(u1a, u1b, 'UserStore.getUser referentially stable')
assert.equal(u1a instanceof User, true, 'User prototype preserved')
assert.equal(
	u1a.getAvatarURL(),
	'https://cdn.discordapp.com/avatars/1/a1.png',
	'User methods preserved',
)
assert.equal(Stores.UserStore.getCurrentUser().globalName, null, 'current user globalName stripped')
assert.equal(Stores.UserStore.getUsers()['1'].globalName, null, 'getUsers globalName stripped')
assert.equal(Stores.UserStore.getUser('5').username, 'Deploy Hook', 'webhook untouched in UserStore')
assert.equal(Stores.UserStore.getUser('5').globalName, 'Deploy Hook Global', 'webhook globalName untouched')

// Layer 2: Flux event payload sanitization
const fluxMsg = dispatchFlux('MESSAGE_CREATE', {
	message: {
		author: { id: '1', username: 'alice123', global_name: 'Alice' },
		member: { nick: 'The Queen' },
		mentions: [{ id: '2', username: 'bob9000', global_name: 'Bob', member: { nick: '👑' } }],
		referenced_message: {
			author: { id: '3', username: 'catperson', global_name: 'Cat' },
			member: { nick: 'ユニコード' },
		},
	},
})
assert.equal(fluxMsg.message.author.global_name, null, 'Flux MESSAGE_CREATE author global_name cleared')
assert.equal(fluxMsg.message.member.nick, null, 'Flux MESSAGE_CREATE member nick cleared')
assert.equal(fluxMsg.message.mentions[0].global_name, null, 'Flux mention global_name cleared')
assert.equal(fluxMsg.message.mentions[0].member.nick, null, 'Flux mention member nick cleared')
assert.equal(fluxMsg.message.referenced_message.member.nick, null, 'Flux reply nick cleared')

const fluxRel = dispatchFlux('RELATIONSHIP_UPDATE', {
	relationship: { nickname: 'Sarah', user: { id: '3', username: 'catperson', global_name: 'Cat' } },
})
assert.equal(fluxRel.relationship.nickname, null, 'Flux relationship nickname cleared')
assert.equal(fluxRel.relationship.user.global_name, null, 'Flux relationship user global_name cleared')

// Layer 3: RowManager.generate (authors, replies, inline @mentions, webhooks)
const renderedMessage = new RowManager().generate({
	rowType: 1,
	message: {
		author: alice,
		nick: 'The Queen',
		referencedMessage: { author: cat, nick: 'Sarah' },
	},
})
assert.equal(renderedMessage.message.username, `${ZWSP}alice123`, 'chat message author')
assert.equal(
	renderedMessage.message.content[1].content[0].content,
	'@bob9000',
	'inline mention rewritten to canonical username',
)
assert.equal(
	renderedMessage.message.referencedMessage.message.username,
	`@${ZWSP}catperson`,
	'row reply author',
)
assert.equal(
	renderedMessage.message.referencedMessage.message.content[0].content[0].content,
	'@catperson',
	'inline mention inside reply snippet rewritten',
)

const webhookMessage = new RowManager().generate({
	rowType: 1,
	message: { author: webhook, nick: 'Deploy Hook', content: [] },
})
assert.equal(webhookMessage.message.username, 'Deploy Hook', 'webhook message author untouched')

// ChatManager.createRow & generateMessageRowData
const chatCreated = new ChatManager().createRow({
	type: 1,
	message: { authorId: '1', username: 'The Queen' },
})
assert.equal(chatCreated.message.username, `${ZWSP}alice123`, 'ChatManager.createRow rewrites author')

const generatedRowData = rowDataModule.generateMessageRowData({
	message: { author: bob, nick: '👑' },
})
assert.equal(generatedRowData.message.username, `${ZWSP}bob9000`, 'generateMessageRowData rewrites author')

// Layer 4: Resolvers & MessageAuthorUtils
assert.equal(usernameUtils.getName(alice), 'alice123', 'global name resolver')
assert.equal(usernameUtils.getName(kernel), 'kernelpanic', 'no alternate name')
assert.equal(usernameUtils.getName(webhook), 'Deploy Hook Global', 'webhook resolver untouched')
assert.equal(userDisplayNames.getUserDisplayName(cat), 'catperson', 'friend nickname resolver')
assert.equal(
	memberNames.getMemberDisplayName({ user: alice, nick: 'The Queen' }),
	'alice123',
	'server nickname resolver',
)
const authorObj = authorUtils.getMessageAuthor({ author: alice })
assert.equal(authorObj.nick, 'alice123', 'MessageAuthorUtils nick rewritten')
assert.equal(authorObj.colorString, '#ff0000', 'MessageAuthorUtils color preserved')

// Layer 5: Presentation components & memo & lazy imported-path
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
assert.equal(
	memoTypingComponent.default.type({
		channel: { id: 'channel', guild_id: 'guild', type: 0 },
	}).props.children,
	'alice123 is typing...',
	'memo TypingIndicator via imported path',
)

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

// Clean stop & re-enable
opts.stop({ plugin: pluginHandle })
for (const fn of cleanups.splice(0).reverse()) fn()
assert.equal(usernameUtils.getName, originalGetName, 'clean unpatch resolver on stop')
assert.equal(Stores.GuildMemberStore.getNick, originalGetNick, 'clean unpatch store on stop')
assert.equal(Stores.GuildMemberStore.getNick('g1', '1'), 'The Queen', 'original nick restored after stop')
assert.equal(reloadRequested, true, 'stop requests reload')

// Re-enable cleanly in same session
opts.start({
	cleanup: (...fns) => cleanups.push(...fns),
	plugin: { startedLate: true, requireReload() {} },
})
assert.equal(Stores.GuildMemberStore.getNick('g1', '1'), null, 're-enable strips store nick again')
for (const fn of cleanups.splice(0).reverse()) fn()

console.log('Valenced UsernameOnly v1.1.0 smoke tests passed')
