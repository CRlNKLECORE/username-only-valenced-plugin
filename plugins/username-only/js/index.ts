import {
	getStore,
	onFluxEventDispatched,
	Stores,
} from '@valenced/discord/flux'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { getModules } from '@valenced/modules/finders'
import {
	withDefaultExport,
	withName,
	withProps,
} from '@valenced/modules/finders/filters'
import { after, before, instead } from '@valenced/patcher'
import type { UnpatchFunction } from '@valenced/patcher/types'
import type { PluginCleanupApi } from '@valenced/plugins/types'
import { cloneElement, isValidElement } from 'react'
import DiagnosticsScreen, {
	diagnostics,
	recordError,
	resetDiagnostics,
} from './diagnostics'

const TAG = '[UsernameOnly]'
// Prevents modern Discord mobile's native chat renderer from recognizing the
// canonical username and substituting the nickname/display name back in.
const ZWSP = '\u200b'
const MESSAGE_ROW_TYPE = 1

type AnyRecord = Record<string, any>
type AliasMap = Map<string, string | null>

interface RowManager {
	prototype: {
		generate(row: unknown): AnyRecord
	}
}

interface ChatManager {
	prototype: {
		createRow?(row: AnyRecord): unknown
		updateRow?(row: AnyRecord): unknown
		updateRows?(rows: AnyRecord[]): unknown
	}
}

interface RowDataModule {
	generateMessageRowData(row: unknown): AnyRecord
}

interface ContentNode {
	type?: string
	content?: unknown
	inContent?: ContentNode[] | null
	items?: ContentNode[][]
	userId?: string
	[key: string]: unknown
}

const resolverTargets = [
	{
		props: ['useName', 'getGlobalName'] as const,
		methods: [
			'getGlobalName',
			'getFormattedName',
			'getName',
			'useName',
			'getUserTag',
			'useUserTag',
			'humanizeName',
		] as const,
	},
	{
		props: ['getMemberDisplayName'] as const,
		methods: ['getMemberDisplayName', 'useMemberDisplayName'] as const,
	},
	{
		props: ['getUserDisplayName'] as const,
		methods: ['getUserDisplayName', 'useUserDisplayName'] as const,
	},
	{
		props: ['getNameForUser'] as const,
		methods: ['getNameForUser', 'useNameForUser'] as const,
	},
	{
		props: ['getDisplayName'] as const,
		methods: ['getDisplayName', 'useDisplayName'] as const,
	},
	{
		props: ['getGuildMemberNickname'] as const,
		methods: ['getGuildMemberNickname', 'useGuildMemberNickname'] as const,
	},
] as const

const authorObjectTargets = [
	{
		props: ['getMessageAuthor'] as const,
		methods: ['getMessageAuthor', 'useMessageAuthor'] as const,
	},
	{
		props: ['useMessageAuthor'] as const,
		methods: ['useMessageAuthor', 'getMessageAuthor'] as const,
	},
	{
		props: ['getAuthor', 'getAuthorFromMessage'] as const,
		methods: ['getAuthor', 'getAuthorFromMessage'] as const,
	},
] as const

const componentTargets = [
	{ name: 'MessageHeader', inlineText: false },
	{ name: 'MessageAuthor', inlineText: false },
	{ name: 'MessageUsername', inlineText: false },
	{ name: 'ReferencedMessage', inlineText: false },
	{ name: 'ReplyPreview', inlineText: false },
	{ name: 'UserRow', inlineText: false },
	{ name: 'MemberRow', inlineText: false },
	{ name: 'MemberListItem', inlineText: false },
	{ name: 'HeaderName', inlineText: false },
	{ name: 'UserProfileCard', inlineText: false },
	{ name: 'UserProfileActionSheet', inlineText: false },
	{ name: 'SimplifiedUserProfileContent', inlineText: false },
	{ name: 'UserProfileHeader', inlineText: false },
	{ name: 'TypingIndicator', inlineText: true },
	{ name: 'ForumPostTypingUsers', inlineText: true },
	{ name: 'UserMention', inlineText: false },
	{ name: 'RemixingUserMention', inlineText: false },
	{ name: 'UserMentionWithAvatarAndTagStyle', inlineText: false },
	{ name: 'UserMentionWithCardStyle', inlineText: false },
	{ name: 'UserMentionWithTextBackgroundStyle', inlineText: false },
	{ name: 'MentionableSelectComponentActionSheet', inlineText: false },
	{ name: 'LaunchPadSearchResultUser', inlineText: false },
	{ name: 'VoiceUser', inlineText: false },
] as const

const filePathTargets = [
	{
		path: 'modules/messages/native/renderer/row_data/ReferencedMessage.tsx',
		inlineText: false,
	},
	{
		path: 'modules/main_tabs_v2/native/shared_components/user_list/UserRow.tsx',
		inlineText: false,
	},
	{
		path: 'modules/profile_customization/native/HeaderName.tsx',
		inlineText: false,
	},
	{
		path: 'modules/user_profile/native/UserProfileCard.tsx',
		inlineText: false,
	},
	{
		path: 'modules/user_profile/native/UserProfileContent.tsx',
		inlineText: false,
	},
	{
		path: 'modules/chat/native/TypingIndicator.tsx',
		inlineText: true,
	},
	{
		path: 'modules/forums/native/posts/ForumPostTypingUsers.tsx',
		inlineText: true,
	},
	{
		path: 'modules/remixing/native/components/RemixingUserMention.tsx',
		inlineText: false,
	},
	{
		path: 'modules/remixing/native/components/UserMentionWithAvatarAndTagStyle.tsx',
		inlineText: false,
	},
	{
		path: 'modules/remixing/native/components/UserMentionWithCardStyle.tsx',
		inlineText: false,
	},
	{
		path: 'modules/remixing/native/components/UserMentionWithTextBackgroundStyle.tsx',
		inlineText: false,
	},
	{
		path: 'modules/interaction_components/native/components/MentionableSelectComponentActionSheet.tsx',
		inlineText: false,
	},
	{
		path: 'modules/launchpad/native/LaunchPadSearchResultUser.tsx',
		inlineText: false,
	},
	{
		path: 'modules/guild_sidebar/native/VoiceUser.tsx',
		inlineText: false,
	},
] as const

const contextKeyBlocklist = new Set([
	'children',
	'style',
	'styles',
	'theme',
	'navigation',
	'ref',
	'icon',
	'avatar',
	'onPress',
	'onLongPress',
	'onLayout',
])

const textPropNames = new Set([
	'children',
	'text',
	'label',
	'title',
	'subtitle',
	'name',
	'displayName',
	'username',
	'authorName',
	'nickname',
])

function isRecord(value: unknown): value is AnyRecord {
	return value !== null && typeof value === 'object'
}

function isWebhook(user: AnyRecord): boolean {
	return user.bot === true && user.discriminator === '0000'
}

function isUser(value: unknown): value is AnyRecord {
	return (
		isRecord(value) &&
		typeof value.username === 'string' &&
		value.username.length > 0 &&
		!isWebhook(value)
	)
}

function isStrictUser(value: unknown): value is AnyRecord {
	return isUser(value) && typeof value.id === 'string'
}

function getStoreSafe(name: string): AnyRecord | undefined {
	try {
		const store = Stores[name] as unknown
		return isRecord(store) ? store : undefined
	} catch {
		return undefined
	}
}

function cloneWithPrototype<T extends AnyRecord>(
	source: T,
	overrides: AnyRecord,
): T {
	const copy = Object.assign(
		Object.create(Object.getPrototypeOf(source)),
		source,
	)
	for (const key of Object.keys(overrides)) {
		Object.defineProperty(copy, key, {
			value: overrides[key],
			enumerable: true,
			configurable: true,
			writable: true,
		})
	}
	return copy
}

const strippedMemberCache = new WeakMap<
	object,
	{ nick: unknown; copy: AnyRecord }
>()
const strippedUserCache = new WeakMap<
	object,
	{
		username: string
		globalName: unknown
		global_name: unknown
		avatar: unknown
		copy: AnyRecord
	}
>()

function stripMemberNick(member: unknown): unknown {
	if (!isRecord(member) || member.nick == null) return member
	const cached = strippedMemberCache.get(member)
	if (cached && cached.nick === member.nick) return cached.copy
	try {
		const copy = cloneWithPrototype(member, { nick: null })
		strippedMemberCache.set(member, { nick: member.nick, copy })
		return copy
	} catch {
		return member
	}
}

function stripUserGlobalName(user: unknown): unknown {
	if (!isUser(user)) return user
	const hasGlobalName = user.globalName != null || user.global_name != null
	const hasDifferentDisplayName =
		typeof user.displayName === 'string' && user.displayName !== user.username
	if (!hasGlobalName && !hasDifferentDisplayName) return user

	const cached = strippedUserCache.get(user)
	if (
		cached &&
		cached.username === user.username &&
		cached.globalName === user.globalName &&
		cached.global_name === user.global_name &&
		cached.avatar === user.avatar
	) {
		return cached.copy
	}

	try {
		const overrides: AnyRecord = {
			globalName: null,
			global_name: null,
		}
		if ('displayName' in user) overrides.displayName = user.username
		const copy = cloneWithPrototype(user, overrides)
		strippedUserCache.set(user, {
			username: user.username,
			globalName: user.globalName,
			global_name: user.global_name,
			avatar: user.avatar,
			copy,
		})
		return copy
	} catch {
		return user
	}
}

function sanitizeRawUser(user: unknown): void {
	if (!isRecord(user) || isWebhook(user)) return
	if (typeof user.username !== 'string' || !user.username.length) return
	if ('global_name' in user && user.global_name != null) user.global_name = null
	if ('globalName' in user && user.globalName != null) user.globalName = null
}

function sanitizeRawMember(member: unknown): void {
	if (!isRecord(member)) return
	if ('nick' in member && member.nick != null) member.nick = null
	if (isRecord(member.user)) sanitizeRawUser(member.user)
}

function sanitizeRawMessage(message: unknown, depth = 0): void {
	if (!isRecord(message) || depth > 3) return
	if (isRecord(message.author)) sanitizeRawUser(message.author)
	if (isRecord(message.member)) sanitizeRawMember(message.member)
	if ('nick' in message && message.nick != null) message.nick = null
	if (Array.isArray(message.mentions)) {
		for (const mention of message.mentions) {
			sanitizeRawUser(mention)
			if (isRecord(mention) && isRecord(mention.member)) {
				sanitizeRawMember(mention.member)
			}
		}
	}
	if (isRecord(message.referenced_message)) {
		sanitizeRawMessage(message.referenced_message, depth + 1)
	}
	if (isRecord(message.referencedMessage)) {
		sanitizeRawMessage(message.referencedMessage, depth + 1)
		if (isRecord(message.referencedMessage.message)) {
			sanitizeRawMessage(message.referencedMessage.message, depth + 1)
		}
	}
	if (isRecord(message.interaction) && isRecord(message.interaction.user)) {
		sanitizeRawUser(message.interaction.user)
	}
	if (
		isRecord(message.interaction_metadata) &&
		isRecord(message.interaction_metadata.user)
	) {
		sanitizeRawUser(message.interaction_metadata.user)
	}
	if (Array.isArray(message.message_snapshots)) {
		for (const snap of message.message_snapshots) {
			if (isRecord(snap) && isRecord(snap.message)) {
				sanitizeRawMessage(snap.message, depth + 1)
			}
		}
	}
}

function findGuildId(
	value: unknown,
	seen = new Set<object>(),
	depth = 0,
): string | undefined {
	if (!isRecord(value) || depth > 4 || seen.has(value)) return undefined
	seen.add(value)

	const direct = value.guildId ?? value.guild_id
	if (typeof direct === 'string') return direct
	if (isRecord(value.channel) && typeof value.channel.guild_id === 'string')
		return value.channel.guild_id

	for (const key of Object.keys(value)) {
		if (contextKeyBlocklist.has(key)) continue
		const result = findGuildId(value[key], seen, depth + 1)
		if (result) return result
	}
	return undefined
}

function setAlias(aliases: AliasMap, alias: unknown, username: string): void {
	if (typeof alias !== 'string' || !alias || alias === username) return
	const previous = aliases.get(alias)
	aliases.set(
		alias,
		previous === undefined || previous === username ? username : null,
	)
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function rewriteText(
	text: string,
	aliases: AliasMap,
	inline: boolean,
): string {
	let current = text
	for (const [alias, username] of aliases) {
		if (!username) continue
		if (current === alias) return username
		if (current === `@${alias}`) return `@${username}`

		const composites = [
			`${alias} (${username})`,
			`${username} (${alias})`,
			`${alias} · ${username}`,
			`${username} · ${alias}`,
		]
		if (composites.includes(current)) return username

		if (inline) {
			const matcher = new RegExp(
				`(^|[\\s,])${escapeRegExp(alias)}(?=$|[\\s,.'’!?])`,
				'gu',
			)
			current = current.replace(
				matcher,
				(_match, prefix: string) => `${prefix}${username}`,
			)
		}
	}
	return current
}

function rewriteTree(
	node: any,
	aliases: AliasMap,
	inline: boolean,
	seen = new Set<object>(),
	depth = 0,
): any {
	if (typeof node === 'string') return rewriteText(node, aliases, inline)
	if (
		node == null ||
		typeof node === 'boolean' ||
		typeof node === 'number' ||
		depth > 14
	) {
		return node
	}

	if (Array.isArray(node)) {
		let changed = false
		const rewritten = node.map(child => {
			const next = rewriteTree(child, aliases, inline, seen, depth + 1)
			changed ||= next !== child
			return next
		})
		return changed ? rewritten : node
	}

	if (!isValidElement(node) || seen.has(node)) return node
	seen.add(node)

	const oldProps = (node as AnyRecord).props
	if (!isRecord(oldProps)) return node

	let changed = false
	const newProps: AnyRecord = { ...oldProps }

	for (const key of Object.keys(oldProps)) {
		const value = oldProps[key]
		let next = value

		if (key === 'children') {
			next = rewriteTree(value, aliases, inline, seen, depth + 1)
		} else if (textPropNames.has(key) && typeof value === 'string') {
			next = rewriteText(value, aliases, inline)
		}

		if (next !== value) {
			changed = true
			newProps[key] = next
		}
	}

	return changed ? cloneElement(node, newProps) : node
}

function patchMethodAfter(
	parent: AnyRecord,
	method: string,
	onResult: (args: any[], result: unknown) => unknown,
): UnpatchFunction {
	return instead(
		parent as Record<string, (...args: any[]) => any>,
		method,
		function (this: unknown, args, orig) {
			const result = Reflect.apply(orig, this, args)
			return onResult(args, result)
		},
	)
}

function patchMethodInstead(
	parent: AnyRecord,
	method: string,
	handler: (
		this: unknown,
		args: any[],
		orig: (...args: any[]) => any,
	) => unknown,
): UnpatchFunction {
	return instead(
		parent as Record<string, (...args: any[]) => any>,
		method,
		handler,
	)
}

export default plugin({
	start({ cleanup, plugin }) {
		resetDiagnostics(Boolean(plugin.startedLate))
		let active = true
		const patchedMethods = new WeakMap<object, Set<string>>()

		let rawGetUser: ((id: string) => unknown) | undefined
		let rawGetNick: ((guildId: string, userId: string) => unknown) | undefined
		let rawGetMember: ((guildId: string, userId: string) => unknown) | undefined
		let rawGetNickname: ((userId: string) => unknown) | undefined

		cleanup(() => {
			active = false
			diagnostics.started = false
		})

		const reservePatch = (parent: object, method: string): boolean => {
			let methods = patchedMethods.get(parent)
			if (!methods) {
				methods = new Set()
				patchedMethods.set(parent, methods)
			}
			if (methods.has(method)) return false
			methods.add(method)
			return true
		}

		const lookupUserRaw = (id: unknown): AnyRecord | undefined => {
			if (typeof id !== 'string') return undefined
			try {
				const userStore = getStoreSafe('UserStore')
				const user = rawGetUser
					? rawGetUser.call(userStore, id)
					: userStore?.getUser?.(id)
				return isUser(user) ? user : undefined
			} catch {
				return undefined
			}
		}

		const addUserAliases = (
			aliases: AliasMap,
			user: AnyRecord,
			guildId?: string,
			contextualNames: unknown[] = [],
		): void => {
			const username = user.username as string
			const rawUser =
				typeof user.id === 'string' ? (lookupUserRaw(user.id) ?? user) : user
			setAlias(aliases, rawUser.globalName, username)
			setAlias(aliases, rawUser.global_name, username)
			setAlias(aliases, user.globalName, username)
			setAlias(aliases, user.displayName, username)

			for (const name of contextualNames) {
				setAlias(
					aliases,
					typeof name === 'string' && name.startsWith('@')
						? name.slice(1)
						: name,
					username,
				)
			}

			if (typeof user.id === 'string') {
				try {
					const relStore = getStoreSafe('RelationshipStore')
					const friendNick = rawGetNickname
						? rawGetNickname.call(relStore, user.id)
						: relStore?.getNickname?.(user.id)
					setAlias(aliases, friendNick, username)
				} catch {}

				if (guildId) {
					try {
						const memberStore = getStoreSafe('GuildMemberStore')
						const nick = rawGetNick
							? rawGetNick.call(memberStore, guildId, user.id)
							: memberStore?.getNick?.(guildId, user.id)
						const member = rawGetMember
							? rawGetMember.call(memberStore, guildId, user.id)
							: memberStore?.getMember?.(guildId, user.id)
						setAlias(aliases, nick, username)
						if (isRecord(member)) setAlias(aliases, member.nick, username)
					} catch {}
				}
			}
		}

		const aliasesFromContext = (
			context: unknown,
			includeTypingUsers: boolean,
		): AliasMap => {
			const aliases: AliasMap = new Map()
			const guildId = findGuildId(context)
			const seen = new Set<object>()
			let budget = 250
			let channel: AnyRecord | undefined

			const visit = (value: unknown, depth = 0): void => {
				if (budget-- <= 0 || depth > 5 || !isRecord(value) || seen.has(value))
					return
				seen.add(value)

				if (isStrictUser(value)) addUserAliases(aliases, value, guildId)

				const nestedUser = isStrictUser(value.user)
					? value.user
					: lookupUserRaw(
							value.userId ??
								value.user_id ??
								value.authorId ??
								value.author_id,
						)

				if (nestedUser) {
					addUserAliases(aliases, nestedUser, guildId, [
						value.nick,
						value.nickname,
						value.displayName,
						value.display_name,
						value.authorName,
						value.name,
						value.username,
						value.text,
					])
				}

				if (isStrictUser(value.author)) {
					addUserAliases(aliases, value.author, guildId, [
						value.nick,
						value.nickname,
						value.displayName,
						value.authorName,
						value.name,
					])
				}

				if (
					typeof value.id === 'string' &&
					('guild_id' in value || 'type' in value)
				) {
					channel ??= value
				}

				for (const key of Object.keys(value)) {
					if (contextKeyBlocklist.has(key) || key.startsWith('_')) continue
					const child = value[key]
					if (typeof child === 'function') continue
					if (Array.isArray(child)) {
						for (const entry of child.slice(0, 50)) visit(entry, depth + 1)
					} else {
						visit(child, depth + 1)
					}
				}
			}

			visit(context)

			if (includeTypingUsers && channel?.id) {
				try {
					const typing = getStoreSafe('TypingStore')?.getTypingUsers?.(
						channel.id,
					)
					const ids = Array.isArray(typing)
						? typing
						: isRecord(typing)
							? Object.keys(typing)
							: []

					for (const id of ids) {
						const user = lookupUserRaw(id)
						if (user) addUserAliases(aliases, user, guildId)
					}
				} catch {}
			}

			for (const [alias, username] of aliases) {
				if (username === null) aliases.delete(alias)
			}
			return aliases
		}

		const canonicalUserFromContext = (
			context: unknown,
		): AnyRecord | undefined => {
			const seen = new Set<object>()
			let budget = 100

			const visit = (value: unknown, depth = 0): AnyRecord | undefined => {
				if (budget-- <= 0 || depth > 4) return undefined
				if (isStrictUser(value)) return value
				if (!isRecord(value) || seen.has(value)) return undefined
				seen.add(value)

				const direct = lookupUserRaw(
					value.userId ?? value.user_id ?? value.authorId ?? value.author_id,
				)
				if (direct) return direct

				for (const key of Object.keys(value)) {
					if (contextKeyBlocklist.has(key)) continue
					const result = visit(value[key], depth + 1)
					if (result) return result
				}
				return undefined
			}

			return visit(context)
		}

		const patchStoreTarget = (
			store: AnyRecord,
			method: string,
			handler: (
				this: unknown,
				args: any[],
				orig: (...args: any[]) => any,
			) => unknown,
		): ((...args: any[]) => any) | undefined => {
			if (typeof store?.[method] !== 'function') return undefined
			const target = Object.isExtensible(store)
				? store
				: Object.getPrototypeOf(store)
			if (!isRecord(target) || typeof target[method] !== 'function')
				return undefined
			if (!reservePatch(target, method)) return undefined
			const origFn = target[method]
			try {
				cleanup(patchMethodInstead(target, method, handler))
				return origFn
			} catch (error) {
				recordError(`store.${method}`, error)
				return undefined
			}
		}

		const withStore = (name: string, onFound: (store: AnyRecord) => void) => {
			try {
				const existing = getStoreSafe(name)
				if (existing) {
					onFound(existing)
					return
				}
				cleanup(
					getStore<AnyRecord>(name, store => {
						if (!active || !isRecord(store)) return
						onFound(store)
					}),
				)
			} catch (error) {
				recordError(`getStore(${name})`, error)
			}
		}

		// =========================================================================
		// LAYER 1: Store-level elimination (GuildMemberStore, RelationshipStore, UserStore)
		// =========================================================================
		withStore('GuildMemberStore', GuildMemberStore => {
			diagnostics.patchedStores.push('GuildMemberStore')
			rawGetNick = patchStoreTarget(GuildMemberStore, 'getNick', () => null)
			patchStoreTarget(GuildMemberStore, 'getNicknames', () => ({}))
			rawGetMember = patchStoreTarget(
				GuildMemberStore,
				'getMember',
				function (args, orig) {
					return stripMemberNick(Reflect.apply(orig, this, args))
				},
			)
			patchStoreTarget(GuildMemberStore, 'getTrueMember', function (args, orig) {
				return stripMemberNick(Reflect.apply(orig, this, args))
			})
			patchStoreTarget(GuildMemberStore, 'getMembers', function (args, orig) {
				const list = Reflect.apply(orig, this, args)
				if (!Array.isArray(list)) return list
				let changed = false
				const next = list.map(member => {
					const stripped = stripMemberNick(member)
					if (stripped !== member) changed = true
					return stripped
				})
				return changed ? next : list
			})
		})

		withStore('RelationshipStore', RelationshipStore => {
			diagnostics.patchedStores.push('RelationshipStore')
			rawGetNickname = patchStoreTarget(
				RelationshipStore,
				'getNickname',
				() => null,
			)
			patchStoreTarget(RelationshipStore, 'getNicknames', () => ({}))
		})

		withStore('UserStore', UserStore => {
			diagnostics.patchedStores.push('UserStore')
			rawGetUser = patchStoreTarget(UserStore, 'getUser', function (args, orig) {
				return stripUserGlobalName(Reflect.apply(orig, this, args))
			})
			patchStoreTarget(UserStore, 'getCurrentUser', function (args, orig) {
				return stripUserGlobalName(Reflect.apply(orig, this, args))
			})
			let lastRawUsers: unknown
			let lastStrippedUsers: AnyRecord | undefined
			patchStoreTarget(UserStore, 'getUsers', function (args, orig) {
				const users = Reflect.apply(orig, this, args)
				if (!isRecord(users)) return users
				if (users === lastRawUsers && lastStrippedUsers)
					return lastStrippedUsers
				const out: AnyRecord = {}
				for (const id of Object.keys(users)) {
					out[id] = stripUserGlobalName(users[id])
				}
				lastRawUsers = users
				lastStrippedUsers = out
				return out
			})
		})

		// =========================================================================
		// LAYER 2: Flux gateway / message payload sanitization
		// =========================================================================
		const safeFlux = (
			eventType: string,
			handler: (payload: AnyRecord) => void,
		) => {
			try {
				cleanup(
					onFluxEventDispatched(eventType, payload => {
						if (!active) return payload
						try {
							if (isRecord(payload)) handler(payload)
						} catch {}
						return payload
					}),
				)
			} catch (error) {
				recordError(`flux(${eventType})`, error)
			}
		}

		safeFlux('MESSAGE_CREATE', p => sanitizeRawMessage(p.message))
		safeFlux('MESSAGE_UPDATE', p => sanitizeRawMessage(p.message))
		safeFlux('LOAD_MESSAGES_SUCCESS', p => {
			if (Array.isArray(p.messages)) {
				for (const m of p.messages) sanitizeRawMessage(m)
			}
		})
		safeFlux('LOAD_MESSAGES_AROUND_SUCCESS', p => {
			if (Array.isArray(p.messages)) {
				for (const m of p.messages) sanitizeRawMessage(m)
			}
		})
		safeFlux('GUILD_MEMBER_ADD', p => sanitizeRawMember(p))
		safeFlux('GUILD_MEMBER_UPDATE', p => sanitizeRawMember(p))
		safeFlux('GUILD_MEMBERS_CHUNK', p => {
			if (Array.isArray(p.members)) {
				for (const m of p.members) sanitizeRawMember(m)
			}
		})
		safeFlux('GUILD_MEMBERS_CHUNK_BATCH', p => {
			if (Array.isArray(p.chunks)) {
				for (const chunk of p.chunks) {
					if (isRecord(chunk) && Array.isArray(chunk.members)) {
						for (const m of chunk.members) sanitizeRawMember(m)
					}
				}
			}
		})
		safeFlux('GUILD_MEMBER_LIST_UPDATE', p => {
			if (Array.isArray(p.ops)) {
				for (const op of p.ops) {
					if (!isRecord(op)) continue
					if (Array.isArray(op.items)) {
						for (const item of op.items) {
							if (isRecord(item) && isRecord(item.member)) {
								sanitizeRawMember(item.member)
							}
						}
					}
					if (isRecord(op.item) && isRecord(op.item.member)) {
						sanitizeRawMember(op.item.member)
					}
				}
			}
		})
		safeFlux('USER_UPDATE', p => sanitizeRawUser(p.user))
		safeFlux('CURRENT_USER_UPDATE', p => sanitizeRawUser(p.user))
		safeFlux('RELATIONSHIP_ADD', p => {
			if (isRecord(p.relationship)) {
				if ('nickname' in p.relationship) p.relationship.nickname = null
				if (isRecord(p.relationship.user)) sanitizeRawUser(p.relationship.user)
			}
		})
		safeFlux('RELATIONSHIP_UPDATE', p => {
			if (isRecord(p.relationship)) {
				if ('nickname' in p.relationship) p.relationship.nickname = null
				if (isRecord(p.relationship.user)) sanitizeRawUser(p.relationship.user)
			}
		})

		// =========================================================================
		// LAYER 3: Chat rows, replies & inline @mentions across ALL 3 row hooks:
		//   - RowManager.prototype.generate
		//   - generateMessageRowData
		//   - ChatManager.prototype.createRow / updateRow / updateRows
		// =========================================================================
		const rewriteMentionNodes = (nodes: ContentNode[]): ContentNode[] => {
			let changed = false
			const result = nodes.map(node => {
				if (!isRecord(node)) return node

				if (node.type === 'mention' && typeof node.userId === 'string') {
					const user = lookupUserRaw(node.userId)
					if (!user) return node

					if (typeof node.content === 'string') {
						const prefix = node.content.startsWith('@') ? '@' : ''
						const nextText = `${prefix}${user.username}`
						if (node.content === nextText) return node
						changed = true
						diagnostics.mentionsRewritten++
						return { ...node, content: nextText }
					}

					if (Array.isArray(node.content)) {
						let innerChanged = false
						const nextContent = node.content.map(child => {
							if (typeof child === 'string') {
								const prefix = child.startsWith('@') ? '@' : ''
								const nextText = `${prefix}${user.username}`
								if (child === nextText) return child
								innerChanged = true
								return nextText
							}
							if (
								isRecord(child) &&
								child.type === 'text' &&
								typeof child.content === 'string'
							) {
								const prefix = child.content.startsWith('@') ? '@' : ''
								const nextText = `${prefix}${user.username}`
								if (child.content === nextText) return child
								innerChanged = true
								return { ...child, content: nextText }
							}
							return child
						})
						if (!innerChanged) return node
						changed = true
						diagnostics.mentionsRewritten++
						return { ...node, content: nextContent }
					}
					return node
				}

				if (Array.isArray(node.content)) {
					const nextContent = rewriteMentionNodes(node.content as ContentNode[])
					if (nextContent !== node.content) {
						changed = true
						return { ...node, content: nextContent }
					}
				}

				if (node.type === 'list' && Array.isArray(node.items)) {
					let itemsChanged = false
					const nextItems = node.items.map(item => {
						if (!Array.isArray(item)) return item
						const nextItem = rewriteMentionNodes(item)
						if (nextItem !== item) itemsChanged = true
						return nextItem
					})
					if (itemsChanged) {
						changed = true
						return { ...node, items: nextItems }
					}
				}

				return node
			})

			return changed ? result : nodes
		}

		const rewriteRowMessage = (message: AnyRecord): AnyRecord => {
			let next = message
			const ensureCopy = () => {
				if (next === message) next = { ...message }
			}

			const authorId =
				message.authorId ??
				message.author_id ??
				message.userId ??
				message.user_id
			const author = lookupUserRaw(authorId)
			const prevUsername = message.username
			if (author && typeof message.username === 'string') {
				const at = message.username.startsWith('@') ? '@' : ''
				const target = `${at}${ZWSP}${author.username}`
				if (message.username !== target) {
					ensureCopy()
					next.username = target
				}
			}

			if (Array.isArray(message.content)) {
				const nextContent = rewriteMentionNodes(
					message.content as ContentNode[],
				)
				if (nextContent !== message.content) {
					ensureCopy()
					next.content = nextContent
				}
			}

			const referenced = message.referencedMessage
			if (isRecord(referenced) && isRecord(referenced.message)) {
				const nextReply = rewriteRowMessage(referenced.message)
				if (nextReply !== referenced.message) {
					ensureCopy()
					next.referencedMessage = { ...referenced, message: nextReply }
				}
			}

			if (isRecord(message.interaction)) {
				const interUser = lookupUserRaw(
					message.interaction.userId ?? message.interaction.user?.id,
				)
				if (
					interUser &&
					typeof message.interaction.username === 'string' &&
					message.interaction.username !== `${ZWSP}${interUser.username}`
				) {
					ensureCopy()
					next.interaction = {
						...message.interaction,
						username: `${ZWSP}${interUser.username}`,
					}
				}
			}

			if (isRecord(message.forwardedMessage)) {
				const nextForward = rewriteRowMessage(message.forwardedMessage)
				if (nextForward !== message.forwardedMessage) {
					ensureCopy()
					next.forwardedMessage = nextForward
				}
			}

			if (isRecord(message.thread) && isRecord(message.thread.lastMessage)) {
				const nextThreadMsg = rewriteRowMessage(message.thread.lastMessage)
				if (nextThreadMsg !== message.thread.lastMessage) {
					ensureCopy()
					next.thread = { ...message.thread, lastMessage: nextThreadMsg }
				}
			}

			if (typeof prevUsername === 'string') {
				diagnostics.lastRowSample = `authorId=${String(authorId)} "${prevUsername.replace(/\u200b/g, '')}" -> "${String(next.username).replace(/\u200b/g, '')}" (user=${author ? author.username : 'not-found'})`
			}

			return next
		}

		const rewriteRowObject = (row: unknown): any => {
			if (!isRecord(row) || row.type !== MESSAGE_ROW_TYPE) return row
			if (!isRecord(row.message)) return row
			diagnostics.rowsSeen++
			try {
				const nextMessage = rewriteRowMessage(row.message)
				if (nextMessage !== row.message) {
					diagnostics.rowsRewritten++
					return { ...row, message: nextMessage }
				}
				return row
			} catch (error) {
				recordError('rewriteRow', error)
				return row
			}
		}

		// 3a. RowManager.prototype.generate
		try {
			cleanup(
				getModules(withName<RowManager>('RowManager'), ({ prototype }) => {
					if (!active) return
					if (!prototype || typeof prototype.generate !== 'function') return
					if (!reservePatch(prototype, 'generate')) return

					try {
						cleanup(after(prototype, 'generate', rewriteRowObject))
						diagnostics.patchedRowHooks.push('RowManager.generate')
					} catch (error) {
						recordError('RowManager.generate', error)
					}
				}),
			)
		} catch (error) {
			recordError('find(RowManager)', error)
		}

		// 3b. generateMessageRowData (alternate message row builder)
		try {
			cleanup(
				getModules(
					withProps<RowDataModule>('generateMessageRowData'),
					mod => {
						if (!active || !isRecord(mod)) return
						if (typeof mod.generateMessageRowData !== 'function') return
						if (!reservePatch(mod, 'generateMessageRowData')) return
						try {
							cleanup(
								after(mod, 'generateMessageRowData', result => {
									if (!isRecord(result) || !isRecord(result.message))
										return result
									diagnostics.rowsSeen++
									const nextMessage = rewriteRowMessage(result.message)
									if (nextMessage !== result.message) {
										diagnostics.rowsRewritten++
										return { ...result, message: nextMessage }
									}
									return result
								}),
							)
							diagnostics.patchedRowHooks.push('generateMessageRowData')
						} catch (error) {
							recordError('generateMessageRowData', error)
						}
					},
				),
			)
		} catch (error) {
			recordError('find(generateMessageRowData)', error)
		}

		// 3c. ChatManager.prototype.createRow / updateRow / updateRows (final JS step before native)
		try {
			cleanup(
				getModules(withName<ChatManager>('ChatManager'), ({ prototype }) => {
					if (!active || !prototype) return

					for (const method of ['createRow', 'updateRow'] as const) {
						if (typeof prototype[method] !== 'function') continue
						if (!reservePatch(prototype, method)) continue
						try {
							cleanup(
								before(
									prototype as Record<string, (...args: any[]) => any>,
									method,
									args => {
										if (isRecord(args[0])) {
											args[0] = rewriteRowObject(args[0])
										}
										return args
									},
								),
							)
							diagnostics.patchedRowHooks.push(`ChatManager.${method}`)
						} catch (error) {
							recordError(`ChatManager.${method}`, error)
						}
					}

					if (
						typeof prototype.updateRows === 'function' &&
						reservePatch(prototype, 'updateRows')
					) {
						try {
							cleanup(
								before(
									prototype as Record<string, (...args: any[]) => any>,
									'updateRows',
									args => {
										if (Array.isArray(args[0])) {
											args[0] = args[0].map(rewriteRowObject)
										}
										return args
									},
								),
							)
							diagnostics.patchedRowHooks.push('ChatManager.updateRows')
						} catch (error) {
							recordError('ChatManager.updateRows', error)
						}
					}
				}),
			)
		} catch (error) {
			recordError('find(ChatManager)', error)
		}

		// =========================================================================
		// LAYER 4: Shared username / display-name resolvers & MessageAuthorUtils
		// =========================================================================
		const patchResolverModule = (
			module: AnyRecord,
			methods: readonly string[],
			label: string,
		): void => {
			for (const method of methods) {
				if (typeof module?.[method] !== 'function') continue
				if (!reservePatch(module, method)) continue
				try {
					cleanup(
						patchMethodAfter(module, method, (args, result) => {
							if (typeof result !== 'string') return result
							return canonicalUserFromContext(args)?.username ?? result
						}),
					)
					diagnostics.patchedResolvers++
				} catch (error) {
					recordError(`resolver(${label}.${method})`, error)
				}
			}
		}

		for (const target of resolverTargets) {
			const [firstProp, ...restProps] = target.props
			const label = target.props.join('+')
			try {
				cleanup(
					getModules(withProps<AnyRecord>(firstProp, ...restProps), module => {
						if (!active || !isRecord(module)) return
						patchResolverModule(module, target.methods, label)
					}),
				)
			} catch (error) {
				recordError(`find(${label})`, error)
			}
		}

		for (const target of authorObjectTargets) {
			const [firstProp, ...restProps] = target.props
			const label = target.props.join('+')
			try {
				cleanup(
					getModules(withProps<AnyRecord>(firstProp, ...restProps), module => {
						if (!active || !isRecord(module)) return
						for (const method of target.methods) {
							if (typeof module[method] !== 'function') continue
							if (!reservePatch(module, method)) continue
							try {
								cleanup(
									patchMethodAfter(module, method, (args, result) => {
										if (!isRecord(result) || typeof result.nick !== 'string')
											return result
										const user = canonicalUserFromContext(args)
										if (!user || result.nick === user.username) return result
										return { ...result, nick: user.username }
									}),
								)
								diagnostics.patchedResolvers++
							} catch (error) {
								recordError(`author(${label}.${method})`, error)
							}
						}
					}),
				)
			} catch (error) {
				recordError(`find(${label})`, error)
			}
		}

		// =========================================================================
		// LAYER 5: Presentation-level React component fallbacks
		// =========================================================================
		const patchPresentationMethod = (
			target: AnyRecord,
			method: string,
			inlineText: boolean,
			label: string,
			registerCleanup: PluginCleanupApi,
		): boolean => {
			const candidate = target?.[method]

			if (isRecord(candidate)) {
				if (typeof candidate.type === 'function') {
					return patchPresentationMethod(
						candidate,
						'type',
						inlineText,
						`${label}.type`,
						registerCleanup,
					)
				}
				if (typeof candidate.render === 'function') {
					return patchPresentationMethod(
						candidate,
						'render',
						inlineText,
						`${label}.render`,
						registerCleanup,
					)
				}
			}

			if (typeof candidate !== 'function') return false
			if (!reservePatch(target, method)) return true
			try {
				registerCleanup(
					patchMethodAfter(target, method, (args, result) => {
						const aliases = aliasesFromContext(args, inlineText)
						return aliases.size ? rewriteTree(result, aliases, inlineText) : result
					}),
				)
				diagnostics.patchedComponents++
				return true
			} catch (error) {
				recordError(`component(${label})`, error)
				return false
			}
		}

		for (const target of componentTargets) {
			try {
				cleanup(
					getModules(withDefaultExport(withName(target.name)), module => {
						if (!active || !isRecord(module)) return
						patchPresentationMethod(
							module,
							'default',
							target.inlineText,
							target.name,
							cleanup,
						)
					}),
				)
			} catch (error) {
				recordError(`find(${target.name})`, error)
			}
		}

		for (const target of filePathTargets) {
			try {
				cleanup(
					getModuleWithImportedPath<AnyRecord>(target.path, exports => {
						if (!active || !isRecord(exports)) return
						const baseName = target.path
							.slice(target.path.lastIndexOf('/') + 1)
							.replace(/\.tsx?$/, '')
						if (
							patchPresentationMethod(
								exports,
								'default',
								target.inlineText,
								target.path,
								cleanup,
							)
						) {
							return
						}
						patchPresentationMethod(
							exports,
							baseName,
							target.inlineText,
							target.path,
							cleanup,
						)
					}),
				)
			} catch (error) {
				recordError(`path(${target.path})`, error)
			}
		}

		if (plugin.startedLate) {
			plugin.requireReload()
		}

		console.info(TAG, 'Started bulletproof Valenced UsernameOnly v1.2.0.')
	},
	stop({ plugin }) {
		plugin.requireReload()
		console.info(TAG, 'Stopped and restored Discord naming behavior.')
	},
	SettingsComponent: DiagnosticsScreen,
})
