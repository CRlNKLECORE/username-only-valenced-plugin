import { Stores } from '@valenced/discord/flux'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { getModules } from '@valenced/modules/finders'
import {
	withDefaultExport,
	withName,
	withProps,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import type { UnpatchFunction } from '@valenced/patcher/types'
import type { PluginCleanupApi } from '@valenced/plugins/types'
import { cloneElement, isValidElement } from 'react'

const TAG = '[UsernameOnly]'
// Prevents modern Discord mobile's native chat renderer from recognizing the
// username and putting the display name / server nickname back.
const ZWSP = '\u200b'
const MESSAGE_ROW_TYPE = 1

type AnyRecord = Record<string, any>
type AliasMap = Map<string, string | null>

interface RowManager {
	prototype: {
		generate(row: unknown): AnyRecord
	}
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
		typeof value.id === 'string' &&
		typeof value.username === 'string' &&
		value.username.length > 0 &&
		!isWebhook(value)
	)
}

function getStoreSafe(name: string): AnyRecord | undefined {
	try {
		const store = Stores[name] as unknown
		return isRecord(store) ? store : undefined
	} catch {
		return undefined
	}
}

function userFromId(id: unknown): AnyRecord | undefined {
	if (typeof id !== 'string') return undefined
	try {
		const user = getStoreSafe('UserStore')?.getUser?.(id)
		return isUser(user) ? user : undefined
	} catch {
		return undefined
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

function addUserAliases(
	aliases: AliasMap,
	user: AnyRecord,
	guildId?: string,
	contextualNames: unknown[] = [],
): void {
	const username = user.username as string
	setAlias(aliases, user.globalName, username)
	setAlias(aliases, user.displayName, username)

	for (const name of contextualNames) {
		setAlias(
			aliases,
			typeof name === 'string' && name.startsWith('@') ? name.slice(1) : name,
			username,
		)
	}

	try {
		setAlias(
			aliases,
			getStoreSafe('RelationshipStore')?.getNickname?.(user.id),
			username,
		)
	} catch {
		// A missing/changed store must not stop other presentation patches.
	}

	if (guildId) {
		try {
			const GuildMemberStore = getStoreSafe('GuildMemberStore')
			setAlias(aliases, GuildMemberStore?.getNick?.(guildId, user.id), username)
			setAlias(
				aliases,
				GuildMemberStore?.getMember?.(guildId, user.id)?.nick,
				username,
			)
		} catch {
			// Fail open if Discord changes the member store.
		}
	}
}

function aliasesFromContext(
	context: unknown,
	includeTypingUsers: boolean,
): AliasMap {
	const aliases: AliasMap = new Map()
	const guildId = findGuildId(context)
	const seen = new Set<object>()
	let budget = 250
	let channel: AnyRecord | undefined

	const visit = (value: unknown, depth = 0): void => {
		if (budget-- <= 0 || depth > 5 || !isRecord(value) || seen.has(value))
			return
		seen.add(value)

		if (isUser(value)) addUserAliases(aliases, value, guildId)

		const nestedUser = isUser(value.user)
			? value.user
			: userFromId(
					value.userId ?? value.user_id ?? value.authorId ?? value.author_id,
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

		if (isUser(value.author)) {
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
			const typing = getStoreSafe('TypingStore')?.getTypingUsers?.(channel.id)
			const ids = Array.isArray(typing)
				? typing
				: isRecord(typing)
					? Object.keys(typing)
					: []

			for (const id of ids) {
				const user = userFromId(id)
				if (user) addUserAliases(aliases, user, guildId)
			}
		} catch {
			// Typing coverage is optional; the rest of the plugin remains active.
		}
	}

	for (const [alias, username] of aliases) {
		if (username === null) aliases.delete(alias)
	}
	return aliases
}

function canonicalUserFromContext(context: unknown): AnyRecord | undefined {
	const seen = new Set<object>()
	let budget = 100

	const visit = (value: unknown, depth = 0): AnyRecord | undefined => {
		if (budget-- <= 0 || depth > 4) return undefined
		if (isUser(value)) return value
		if (!isRecord(value) || seen.has(value)) return undefined
		seen.add(value)

		const direct = userFromId(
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

function cloneRecord<T extends AnyRecord>(value: T): T {
	return Object.assign(Object.create(Object.getPrototypeOf(value)), value)
}

function canonicalizeRenderedMessage(
	message: unknown,
	fallbackUser?: unknown,
): unknown {
	if (!isRecord(message)) return message
	const user = isUser(fallbackUser)
		? fallbackUser
		: userFromId(
				message.authorId ??
					message.author_id ??
					message.userId ??
					message.user_id,
			)
	if (!user) return message

	const prefix =
		typeof message.username === 'string' && message.username.startsWith('@')
			? '@'
			: ''
	const targetUsername = `${prefix}${ZWSP}${user.username}`
	if (message.username === targetUsername) return message

	const next = cloneRecord(message)
	next.username = targetUsername
	return next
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

export default plugin({
	start({ cleanup, plugin }) {
		let active = true
		const patchedMethods = new WeakMap<object, Set<string>>()

		cleanup(() => {
			active = false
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

		const patchResolverModule = (
			module: AnyRecord,
			methods: readonly string[],
			label: string,
		): number => {
			let count = 0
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
					count++
				} catch (error) {
					console.warn(TAG, `Failed to patch ${label}.${method}`, error)
				}
			}
			return count
		}

		const patchPresentationMethod = (
			target: AnyRecord,
			method: string,
			inlineText: boolean,
			label: string,
			registerCleanup: PluginCleanupApi,
		): boolean => {
			const candidate = target?.[method]

			// Support React.memo and React.forwardRef component exports as well as functions.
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
				return true
			} catch (error) {
				console.warn(TAG, `Failed to patch component ${label}`, error)
				return false
			}
		}

		// 1. Patch RowManager.prototype.generate for chat message authors and reply previews.
		cleanup(
			getModules(withName<RowManager>('RowManager'), RowManager => {
				if (!active) return
				const prototype = RowManager?.prototype
				if (!prototype || typeof prototype.generate !== 'function') return
				if (!reservePatch(prototype, 'generate')) return

				try {
					cleanup(
						patchMethodAfter(prototype, 'generate', (args, result) => {
							const sourceRow = isRecord(args[0]) ? args[0] : undefined
							const isMessageRow =
								isRecord(result) &&
								(result.type === MESSAGE_ROW_TYPE ||
									sourceRow?.rowType === MESSAGE_ROW_TYPE)

							if (!isMessageRow || !isRecord(result.message)) return result

							const sourceMessage = isRecord(sourceRow?.message)
								? sourceRow.message
								: undefined
							const nextMessage = canonicalizeRenderedMessage(
								result.message,
								sourceMessage?.author,
							) as AnyRecord

							let finalMessage = nextMessage
							const renderedReference = nextMessage?.referencedMessage
							if (
								isRecord(renderedReference) &&
								isRecord(renderedReference.message)
							) {
								const sourceReference = isRecord(sourceMessage)
									? (sourceMessage.referencedMessage ??
										sourceMessage.referenced_message)
									: undefined
								const nextRefMessage = canonicalizeRenderedMessage(
									renderedReference.message,
									isRecord(sourceReference)
										? (sourceReference.author ??
												sourceReference.message?.author)
										: undefined,
								)
								if (nextRefMessage !== renderedReference.message) {
									if (finalMessage === result.message)
										finalMessage = cloneRecord(result.message)
									const nextReference = cloneRecord(renderedReference)
									nextReference.message = nextRefMessage
									finalMessage.referencedMessage = nextReference
								}
							}

							if (finalMessage === result.message) return result
							const nextResult = cloneRecord(result)
							nextResult.message = finalMessage
							return nextResult
						}),
					)
				} catch (error) {
					console.warn(TAG, 'Failed to patch RowManager.generate', error)
				}
			}),
		)

		// 2. Patch shared username/display-name resolvers (including lazily initialized modules).
		for (const target of resolverTargets) {
			const [firstProp, ...restProps] = target.props
			const label = target.props.join('+')
			cleanup(
				getModules(withProps<AnyRecord>(firstProp, ...restProps), module => {
					if (!active || !isRecord(module)) return
					patchResolverModule(module, target.methods, label)
				}),
			)
		}

		// 3. Patch known presentation components by default-export name.
		for (const target of componentTargets) {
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
		}

		// 4. Patch known presentation components by Discord's imported file path.
		for (const target of filePathTargets) {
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
		}

		// Existing rendered chat rows are cached by Discord; reload refreshes already-mounted messages.
		if (plugin.startedLate) {
			plugin.requireReload()
		}

		console.info(TAG, 'Started Valenced UsernameOnly patches.')
	},
	stop({ plugin }) {
		plugin.requireReload()
		console.info(TAG, 'Stopped and restored Discord naming behavior.')
	},
})
