export type Settings = {
	/** Route every soundboard play through mic (even if Discord would send it normally). */
	forceAllThroughMic: boolean
	/** Unlock locked soundboards / sounds so they can be played through mic. */
	unlockSoundboardPermissions: boolean
}

export const DefaultSettings: Settings = {
	forceAllThroughMic: false,
	unlockSoundboardPermissions: true,
}
