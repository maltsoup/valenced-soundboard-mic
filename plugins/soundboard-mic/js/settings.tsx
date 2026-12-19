import { Design } from '@valenced/discord/design'
import type { JsonStorage } from '@valenced/json-storage'
import { DefaultSettings, type Settings } from './shared'

export default function SettingsComponent({
	api,
}: {
	api: { jsonStorage: JsonStorage<Settings> }
}) {
	const { jsonStorage } = api
	const settings = { ...DefaultSettings, ...jsonStorage.use() }

	return (
		<valenced.components.Page>
			<Design.Stack spacing={24}>
				<Design.TableRowGroup
					title="Soundboard Mic"
					description="Control how soundboard sounds are played in voice."
				>
					<Design.TableSwitchRow
						icon={
							<valenced.components.TableRowAssetIcon name="MicrophoneIcon" />
						}
						label="Play every sound through mic"
						subLabel="When enabled, any soundboard you play is routed through your mic audio instead of Discord's normal soundboard send."
						value={settings.forceAllThroughMic}
						onValueChange={(value: boolean) =>
							jsonStorage.set({ forceAllThroughMic: value })
						}
					/>
					<Design.TableSwitchRow
						icon={
							<valenced.components.TableRowAssetIcon name="SoundboardIcon" />
						}
						label="Unlock soundboard permissions"
						subLabel="Lets you press and play locked soundboard sounds by routing them through your mic (even without Nitro/permission)."
						value={settings.unlockSoundboardPermissions}
						onValueChange={(value: boolean) =>
							jsonStorage.set({ unlockSoundboardPermissions: value })
						}
					/>
				</Design.TableRowGroup>

				<Design.Text variant="text-sm/normal" color="text-muted">
					Notes: This needs the plugin's native Android component to play audio
					through the mic. If the native part is missing, sounds fall back to
					normal behavior.
				</Design.Text>
			</Design.Stack>
		</valenced.components.Page>
	)
}
