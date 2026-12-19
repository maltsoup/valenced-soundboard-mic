import { Stores } from '@valenced/discord/flux'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { before, instead } from '@valenced/patcher'
import SettingsComponent from './settings'
import { DefaultSettings, type Settings } from './shared'
import type { JsonStorage } from '@valenced/json-storage'

// Native bridge (Android loader.jar provides these methods)
const native = (valenced as any).modules?.native
const callNativeMethod = (name: string, args: unknown[]) =>
	native?.callNativeMethod?.(name, args) as Promise<any>

let storage: JsonStorage<Settings> | undefined
let nativeReady = false
let originalCanUseSoundboardSound: ((...args: any[]) => boolean) | undefined
let unpatchForceAudio: (() => void) | undefined

const prefetched = new Set<string>()
let forceAudioRefCount = 0
let realForceAudioInput = false

const VOLUME_SCALE = 0.38

function getSettings(): Settings {
	const cached = (storage?.cache as Partial<Settings> | undefined) ?? {}
	return { ...DefaultSettings, ...cached }
}

function getDispatcher(): any {
	return (valenced as any).discord?.common?.flux?.Dispatcher
}

function getMediaEngine(): any {
	return (Stores as any).MediaEngineStore?.getMediaEngine?.()
}

function forEachDefaultConnection(fn: (conn: any) => void) {
	getMediaEngine()?.eachConnection?.((conn: any) => {
		if (conn?.context === 'default' && typeof conn.setForceAudioInput === 'function') {
			fn(conn)
		}
	})
}

function ensureForceAudioPatch() {
	if (unpatchForceAudio) return
	forEachDefaultConnection((conn) => {
		if (unpatchForceAudio) return
		const proto = Object.getPrototypeOf(conn)
		if (typeof proto?.setForceAudioInput === 'function') {
			unpatchForceAudio = before(proto, 'setForceAudioInput', (args: any[]) => {
				// Track what Discord is trying to set, but keep it forced while we're playing.
				realForceAudioInput = !!args[0]
				if (forceAudioRefCount > 0) args[0] = true
				return args
			})
		}
	})
}

function bumpForceAudio(durationMs: number) {
	ensureForceAudioPatch()
	forceAudioRefCount++
	forEachDefaultConnection((conn) => conn.setForceAudioInput(realForceAudioInput))
	setTimeout(() => {
		forceAudioRefCount = Math.max(0, forceAudioRefCount - 1)
		if (forceAudioRefCount === 0) {
			forEachDefaultConnection((conn) => conn.setForceAudioInput(realForceAudioInput))
		}
	}, durationMs + 300)
}

function getCurrentUserId(): string | undefined {
	return (Stores as any).UserStore?.getCurrentUser?.()?.id
}

function canUseSound(user: any, sound: any, channel: any): boolean {
	try {
		if (!originalCanUseSoundboardSound) return true
		return !!originalCanUseSoundboardSound(user, sound, channel, true)
	} catch {
		return true
	}
}

function buildSoundUrl(soundId: string): string {
	return `https://cdn.discordapp.com/soundboard-sounds/${soundId}`
}

let getSoundUrl: (id: string) => string = buildSoundUrl

function prefetchSound(sound: any) {
	const soundId = String(sound?.soundId ?? '')
	if (!soundId || prefetched.has(soundId)) return
	prefetched.add(soundId)
	callNativeMethod('mlemsbmic.prefetch', [soundId, getSoundUrl(soundId)])?.catch?.(() => {
		prefetched.delete(soundId)
	})
}

async function playThroughMic(channelId: string, sound: any, logger: any) {
	const soundId = String(sound.soundId)
	const volume = (sound.volume ?? 1) * VOLUME_SCALE
	const ms = await callNativeMethod('mlemsbmic.play', [soundId, getSoundUrl(soundId), volume]).catch(() => -1)

	if (typeof ms !== 'number' || ms < 0) {
		logger.warn(`soundboard mic: couldn't play ${soundId}`)
		return
	}

	bumpForceAudio(ms)

	// Emit the same local effect Discord would so others see the soundboard animation/overlay.
	const emoji = sound.emojiId || sound.emojiName
		? { id: sound.emojiId ?? null, name: sound.emojiName ?? null, animated: false }
		: null

	const numericId = /^\d{1,5}$/.test(soundId) ? Number(soundId) : soundId
	const extraGuild = sound.guildId && sound.guildId !== '0' ? { sourceGuildId: sound.guildId } : {}

	getDispatcher()?.dispatch?.({
		type: 'VOICE_CHANNEL_EFFECT_SEND',
		emoji,
		channelId,
		userId: getCurrentUserId(),
		animationType: 1,
		animationId: 0,
		soundId: numericId,
		soundVolume: sound.volume ?? 1,
		isEcho: false,
		...extraGuild,
	})
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, logger, jsonStorage }) {
		storage = jsonStorage

		// Check native availability.
		callNativeMethod('mlemsbmic.state', [])
			?.then?.(() => {
				nativeReady = true
			})
			?.catch?.((e: any) => {
				logger.warn('soundboard mic: native part missing, sounds stay locked', e)
			})

		// Stop playing when user deafens/mutes/leaves, like original plugin.
		const stopAll = () => {
			callNativeMethod('mlemsbmic.stopAll', [])?.catch?.(() => {})
		}
		const stopEvents = ['AUDIO_TOGGLE_SELF_DEAF', 'AUDIO_TOGGLE_SELF_MUTE', 'VOICE_CHANNEL_SELECT']
		for (const ev of stopEvents) getDispatcher()?.subscribe?.(ev, stopAll)
		getDispatcher()?.subscribe?.('RTC_CONNECTION_STATE', ensureForceAudioPatch)

		cleanup(() => {
			for (const ev of stopEvents) getDispatcher()?.unsubscribe?.(ev, stopAll)
			getDispatcher()?.unsubscribe?.('RTC_CONNECTION_STATE', ensureForceAudioPatch)
		})

		ensureForceAudioPatch()

		// Patch: canUseSoundboardSound -> unlock when enabled.
		cleanup(
			getModules(
				withProps('canUseSoundboardSound', 'canMakeSound'),
				(mod: any) => {
					originalCanUseSoundboardSound = mod.canUseSoundboardSound
					cleanup(
						instead(mod, 'canUseSoundboardSound', (args: any[], orig: any) => {
							const [/*user*/, sound] = args
							if (orig(...args)) return true
							const s = getSettings()
							if (nativeReady && s.unlockSoundboardPermissions) {
								prefetchSound(sound)
								return true
							}
							return false
						}),
					)
				},
				{ max: 1 },
			),
		)

		// Patch: hide nitro-locked section marker when unlocked.
		cleanup(
			getModules(
				withProps('isSoundboardSectionNitroLocked'),
				(mod: any) => {
					cleanup(
						instead(mod, 'isSoundboardSectionNitroLocked', (args: any[], orig: any) => {
							const s = getSettings()
							return nativeReady && s.unlockSoundboardPermissions ? false : orig(...args)
						}),
					)
				},
				{ max: 1 },
			),
		)

		// Patch: get sound URL helper if present (matches original behavior).
		cleanup(
			getModules(
				withProps('getSoundboardSoundURL'),
				(mod: any) => {
					const orig = mod.getSoundboardSoundURL
					getSoundUrl = (id: string) => {
						try {
							return orig(id) || buildSoundUrl(id)
						} catch {
							return buildSoundUrl(id)
						}
					}
				},
				{ max: 1 },
			),
		)

		// Patch: route send to mic when needed/forced.
		cleanup(
			getModules(
				withProps('sendVoiceChannelSoundboardEffect', 'sendVoiceChannelSoundboardEcho'),
				(mod: any) => {
					cleanup(
						instead(mod, 'sendVoiceChannelSoundboardEffect', (args: any[], orig: any) => {
							const [channelId, sound] = args
							const s = getSettings()
							const shouldMic =
								nativeReady &&
								!!sound &&
								(s.forceAllThroughMic || !canUseSound((Stores as any).UserStore.getCurrentUser(), sound, (Stores as any).ChannelStore.getChannel(channelId)))

							if (!shouldMic) return orig(...args)

							playThroughMic(channelId, sound, logger).catch((e) => logger.error('soundboard mic: play failed', e))
							return Promise.resolve()
						}),
					)
				},
				{ max: 1 },
			),
		)

		// Final cleanup.
		cleanup(() => {
			callNativeMethod('mlemsbmic.stopAll', [])?.catch?.(() => {})
			forceAudioRefCount = 0
			if (unpatchForceAudio) {
				forEachDefaultConnection((conn) => conn.setForceAudioInput(realForceAudioInput))
				unpatchForceAudio()
				unpatchForceAudio = undefined
			}
			nativeReady = false
			originalCanUseSoundboardSound = undefined
			prefetched.clear()
		})
	},
	SettingsComponent,
})
