import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { reloadApp } from '@valenced/modules/native/app'
import { ScrollView } from 'react-native'

export interface DiagnosticsState {
	version: string
	started: boolean
	startedLate: boolean
	patchedStores: string[]
	patchedRowHooks: string[]
	patchedResolvers: number
	patchedComponents: number
	rowsSeen: number
	rowsRewritten: number
	mentionsRewritten: number
	lastRowSample: string
	errors: string[]
}

export const diagnostics: DiagnosticsState = {
	version: '1.2.1',
	started: false,
	startedLate: false,
	patchedStores: [],
	patchedRowHooks: [],
	patchedResolvers: 0,
	patchedComponents: 0,
	rowsSeen: 0,
	rowsRewritten: 0,
	mentionsRewritten: 0,
	lastRowSample: 'none yet',
	errors: [],
}

export function resetDiagnostics(startedLate: boolean): void {
	diagnostics.started = true
	diagnostics.startedLate = startedLate
	diagnostics.patchedStores = []
	diagnostics.patchedRowHooks = []
	diagnostics.patchedResolvers = 0
	diagnostics.patchedComponents = 0
	diagnostics.rowsSeen = 0
	diagnostics.rowsRewritten = 0
	diagnostics.mentionsRewritten = 0
	diagnostics.lastRowSample = 'none yet'
	diagnostics.errors = []
}

export function recordError(label: string, error: unknown): void {
	const msg =
		error instanceof Error
			? `${label}: ${error.message}`
			: `${label}: ${String(error)}`
	if (diagnostics.errors.length < 15) diagnostics.errors.push(msg)
}

function getCurrentUserSummary(): string {
	try {
		const userStore = Stores.UserStore as
			| { getCurrentUser?: () => Record<string, any> | undefined }
			| undefined
		const me = userStore?.getCurrentUser?.()
		if (!me) return 'UserStore.getCurrentUser() = null'
		return `username=${String(me.username)}, globalName=${String(me.globalName)}`
	} catch (e) {
		return `error: ${String(e)}`
	}
}

function formatDiagnosticsReport(): string {
	return [
		`UsernameOnly v${diagnostics.version}`,
		`started=${diagnostics.started} startedLate=${diagnostics.startedLate}`,
		`stores=[${diagnostics.patchedStores.join(', ')}]`,
		`rowHooks=[${diagnostics.patchedRowHooks.join(', ')}]`,
		`resolvers=${diagnostics.patchedResolvers} components=${diagnostics.patchedComponents}`,
		`rowsSeen=${diagnostics.rowsSeen} rowsRewritten=${diagnostics.rowsRewritten} mentionsRewritten=${diagnostics.mentionsRewritten}`,
		`currentUser: ${getCurrentUserSummary()}`,
		`lastRow: ${diagnostics.lastRowSample}`,
		`errors(${diagnostics.errors.length}): ${diagnostics.errors.join(' | ') || 'none'}`,
	].join('\n')
}

export default function DiagnosticsScreen() {
	const { TableRowGroup, TableRow, Stack, Button } = Design
	const report = formatDiagnosticsReport()

	return (
		<Page>
			<ScrollView>
				<Stack spacing={16}>
					<TableRowGroup
						title="UsernameOnly Status (All Rules Always Active)"
						hasIcons
					>
						<TableRow
							icon={<TableRowAssetIcon name="AtIcon" />}
							label={`Version ${diagnostics.version}`}
							subLabel={`Started: ${diagnostics.started ? 'yes' : 'no'} | Late start: ${diagnostics.startedLate ? 'yes (reload needed)' : 'no'}`}
						/>
						<TableRow
							icon={<TableRowAssetIcon name="SettingsIcon" />}
							label="Patched Stores"
							subLabel={diagnostics.patchedStores.join(', ') || 'none'}
						/>
						<TableRow
							icon={<TableRowAssetIcon name="ChatIcon" />}
							label="Patched Chat/Row Hooks"
							subLabel={diagnostics.patchedRowHooks.join(', ') || 'none'}
						/>
						<TableRow
							icon={<TableRowAssetIcon name="CircleCheckIcon" />}
							label="Activity Counters"
							subLabel={`Rows: ${diagnostics.rowsRewritten}/${diagnostics.rowsSeen} | Mentions: ${diagnostics.mentionsRewritten} | Resolvers: ${diagnostics.patchedResolvers} | Components: ${diagnostics.patchedComponents}`}
						/>
						<TableRow
							icon={<TableRowAssetIcon name="UserIcon" />}
							label="Current User Check"
							subLabel={getCurrentUserSummary()}
						/>
						<TableRow
							icon={<TableRowAssetIcon name="FileIcon" />}
							label="Last Intercepted Row"
							subLabel={diagnostics.lastRowSample}
						/>
						<TableRow
							icon={<TableRowAssetIcon name="CircleErrorIcon" />}
							label={`Errors (${diagnostics.errors.length})`}
							subLabel={diagnostics.errors.join('\n') || 'None'}
						/>
					</TableRowGroup>
					<Stack spacing={8}>
						<Button
							text="Copy Diagnostics"
							variant="primary"
							onPress={() => {
								Clipboard.setString(report)
								ToastActionCreators.open('USERNAME_ONLY_COPIED', {
									text: 'Copied UsernameOnly diagnostics',
								})
							}}
						/>
						<Button
							text="Reload Discord"
							variant="secondary"
							onPress={() => reloadApp()}
						/>
					</Stack>
				</Stack>
			</ScrollView>
		</Page>
	)
}
