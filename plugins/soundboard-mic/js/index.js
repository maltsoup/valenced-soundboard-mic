(function (e) {
	Object.defineProperty(e, Symbol.toStringTag, { value: "Module" });

	const nativeCall = (name, args) => valenced.modules.native.callNativeMethod(name, args);
	const getDispatcher = () => valenced.discord.common.flux.Dispatcher;
	const VOLUME_SCALE = 0.38;

	let storage;
	let nativeReady = false;
	let originalCanUseSoundboardSound;
	let unpatchForceAudio;
	let prefetched = new Set();
	let forceAudioRefCount = 0;
	let realForceAudioInput = false;
	let getSoundUrl = (id) => `https://cdn.discordapp.com/soundboard-sounds/${id}`;

	const DefaultSettings = {
		forceAllThroughMic: false,
		unlockSoundboardPermissions: true,
	};

	function getSettings() {
		const cached = (storage && storage.cache) || {};
		return { ...DefaultSettings, ...cached };
	}

	function getMediaEngine() {
		return valenced.discord.flux.Stores.MediaEngineStore?.getMediaEngine?.();
	}

	function forEachDefaultConnection(fn) {
		getMediaEngine()?.eachConnection?.((conn) => {
			if (conn?.context === "default" && typeof conn.setForceAudioInput === "function") fn(conn);
		});
	}

	function ensureForceAudioPatch() {
		if (unpatchForceAudio) return;
		forEachDefaultConnection((conn) => {
			if (unpatchForceAudio) return;
			const proto = Object.getPrototypeOf(conn);
			if (typeof proto?.setForceAudioInput === "function") {
				unpatchForceAudio = valenced.patcher.before(proto, "setForceAudioInput", (args) => {
					realForceAudioInput = !!args[0];
					if (forceAudioRefCount > 0) args[0] = true;
					return args;
				});
			}
		});
	}

	function bumpForceAudio(durationMs) {
		ensureForceAudioPatch();
		forceAudioRefCount++;
		forEachDefaultConnection((conn) => conn.setForceAudioInput(realForceAudioInput));
		setTimeout(() => {
			forceAudioRefCount = Math.max(0, forceAudioRefCount - 1);
			if (forceAudioRefCount === 0) {
				forEachDefaultConnection((conn) => conn.setForceAudioInput(realForceAudioInput));
			}
		}, durationMs + 300);
	}

	function getCurrentUser() {
		return valenced.discord.flux.Stores.UserStore?.getCurrentUser?.();
	}

	function getCurrentUserId() {
		return getCurrentUser()?.id;
	}

	function canUseSound(sound, channelId) {
		try {
			if (!originalCanUseSoundboardSound) return true;
			const user = getCurrentUser();
			const channel = valenced.discord.flux.Stores.ChannelStore.getChannel(channelId);
			return !!originalCanUseSoundboardSound(user, sound, channel, true);
		} catch {
			return true;
		}
	}

	function prefetchSound(sound) {
		const soundId = String(sound?.soundId ?? "");
		if (!soundId || prefetched.has(soundId)) return;
		prefetched.add(soundId);
		nativeCall("mlemsbmic.prefetch", [soundId, getSoundUrl(soundId)]).catch(() => prefetched.delete(soundId));
	}

	async function playThroughMic(channelId, sound, logger) {
		const soundId = String(sound.soundId);
		const volume = (sound.volume ?? 1) * VOLUME_SCALE;
		const ms = await nativeCall("mlemsbmic.play", [soundId, getSoundUrl(soundId), volume]).catch(() => -1);

		if (typeof ms !== "number" || ms < 0) {
			logger.warn(`soundboard mic: couldn't play ${soundId}`);
			return;
		}

		bumpForceAudio(ms);

		const emoji = sound.emojiId || sound.emojiName
			? { id: sound.emojiId ?? null, name: sound.emojiName ?? null, animated: false }
			: null;
		const numericId = /^\d{1,5}$/.test(soundId) ? Number(soundId) : soundId;
		const extraGuild = sound.guildId && sound.guildId !== "0" ? { sourceGuildId: sound.guildId } : {};

		getDispatcher().dispatch({
			type: "VOICE_CHANNEL_EFFECT_SEND",
			emoji,
			channelId,
			userId: getCurrentUserId(),
			animationType: 1,
			animationId: 0,
			soundId: numericId,
			soundVolume: sound.volume ?? 1,
			isEcho: false,
			...extraGuild,
		});
	}

	// Settings UI (uses global valenced React/Design components; no JSX transform needed)
	function SettingsComponent({ api }) {
		const { jsonStorage } = api;
		const R = valenced.react.React;
		const D = valenced.discord.design.Design;
		const C = valenced.components;
		const h = R.createElement;

		// use jsonStorage.use() hook if available, else fall back to cache
		const used = typeof jsonStorage.use === "function" ? jsonStorage.use() : (jsonStorage.cache || {});
		const settings = { ...DefaultSettings, ...used };

		return h(C.Page, null,
			h(D.Stack, { spacing: 24 },
				h(D.TableRowGroup, {
					title: "Soundboard Mic",
					description: "Control how soundboard sounds are played in voice.",
				},
					h(D.TableSwitchRow, {
						icon: h(C.TableRowAssetIcon, { name: "MicrophoneIcon" }),
						label: "Play every sound through mic",
						subLabel: "When enabled, any soundboard you play is routed through your mic audio instead of Discord's normal soundboard send (works even if you have Nitro).",
						value: !!settings.forceAllThroughMic,
						onValueChange: (v) => jsonStorage.set({ forceAllThroughMic: !!v }),
					}),
					h(D.TableSwitchRow, {
						icon: h(C.TableRowAssetIcon, { name: "SoundboardIcon" }),
						label: "Unlock soundboard permissions",
						subLabel: "Lets you press and play locked soundboard sounds by routing them through your mic, even without Nitro or server permission.",
						value: !!settings.unlockSoundboardPermissions,
						onValueChange: (v) => jsonStorage.set({ unlockSoundboardPermissions: !!v }),
					})
				),
				h(D.Text, { variant: "text-sm/normal", color: "text-muted" },
					"Needs the plugin's native Android component to inject audio into the mic. If it's missing, sounds fall back to normal behavior."
				)
			)
		);
	}

	e.default = plugin({
		jsonStorage: {
			load: true,
			default: DefaultSettings,
		},
		start({ cleanup, logger, jsonStorage }) {
			storage = jsonStorage;

			nativeCall("mlemsbmic.state", [])
				.then(() => { nativeReady = true; })
				.catch((err) => logger.warn("soundboard mic: native part missing, sounds stay locked", err));

			const stopAll = () => { nativeCall("mlemsbmic.stopAll", []).catch(() => {}); };
			const stopEvents = ["AUDIO_TOGGLE_SELF_DEAF", "AUDIO_TOGGLE_SELF_MUTE", "VOICE_CHANNEL_SELECT"];
			for (const ev of stopEvents) getDispatcher().subscribe(ev, stopAll);
			getDispatcher().subscribe("RTC_CONNECTION_STATE", ensureForceAudioPatch);
			cleanup(() => {
				for (const ev of stopEvents) getDispatcher().unsubscribe(ev, stopAll);
				getDispatcher().unsubscribe("RTC_CONNECTION_STATE", ensureForceAudioPatch);
			});

			ensureForceAudioPatch();

			// Unlock: allow using sounds that are normally locked (so they can be clicked).
			cleanup(
				valenced.modules.finders.getModules(
					valenced.modules.finders.filters.withProps("canUseSoundboardSound", "canMakeSound"),
					(mod) => {
						originalCanUseSoundboardSound = mod.canUseSoundboardSound;
						cleanup(
							valenced.patcher.instead(mod, "canUseSoundboardSound", (args, orig) => {
								if (orig(...args)) return true;
								const s = getSettings();
								const sound = args[1];
								// Allow clicking locked sounds when either toggle is active.
								if (nativeReady && (s.unlockSoundboardPermissions || s.forceAllThroughMic)) {
									prefetchSound(sound);
									return true; // let the UI treat it as usable; we'll route through mic on send
								}
								return false;
							})
						);
					},
					{ max: 1 }
				)
			);

			// Hide "nitro locked" section styling when unlocking is active.
			cleanup(
				valenced.modules.finders.getModules(
					valenced.modules.finders.filters.withProps("isSoundboardSectionNitroLocked"),
					(mod) => {
						cleanup(
							valenced.patcher.instead(mod, "isSoundboardSectionNitroLocked", (args, orig) => {
								const s = getSettings();
								return (nativeReady && s.unlockSoundboardPermissions) ? false : orig(...args);
							})
						);
					},
					{ max: 1 }
				)
			);

			// Use Discord's own sound URL resolver when available.
			cleanup(
				valenced.modules.finders.getModules(
					valenced.modules.finders.filters.withProps("getSoundboardSoundURL"),
					(mod) => {
						const orig = mod.getSoundboardSoundURL;
						getSoundUrl = (id) => {
							try { return orig(id) || `https://cdn.discordapp.com/soundboard-sounds/${id}`; }
							catch { return `https://cdn.discordapp.com/soundboard-sounds/${id}`; }
						};
					},
					{ max: 1 }
				)
			);

			// Intercept send: route through mic when forced OR when the sound isn't normally usable.
			cleanup(
				valenced.modules.finders.getModules(
					valenced.modules.finders.filters.withProps("sendVoiceChannelSoundboardEffect", "sendVoiceChannelSoundboardEcho"),
					(mod) => {
						cleanup(
							valenced.patcher.instead(mod, "sendVoiceChannelSoundboardEffect", (args, orig) => {
								const [channelId, sound] = args;
								const s = getSettings();
								if (!nativeReady || !sound) return orig(...args);

								const forceMic = !!s.forceAllThroughMic;
								const notNormallyUsable = !canUseSound(sound, channelId);
								const shouldMic = forceMic || (s.unlockSoundboardPermissions && notNormallyUsable);

								if (!shouldMic) return orig(...args);

								playThroughMic(channelId, sound, logger).catch((err) => logger.error("soundboard mic: play failed", err));
								return Promise.resolve();
							})
						);
					},
					{ max: 1 }
				)
			);

			cleanup(() => {
				nativeCall("mlemsbmic.stopAll", []).catch(() => {});
				forceAudioRefCount = 0;
				if (unpatchForceAudio) {
					forEachDefaultConnection((conn) => conn.setForceAudioInput(realForceAudioInput));
					unpatchForceAudio();
					unpatchForceAudio = undefined;
				}
				nativeReady = false;
				originalCanUseSoundboardSound = undefined;
				prefetched.clear();
			});
		},
		SettingsComponent,
	});
})({});
