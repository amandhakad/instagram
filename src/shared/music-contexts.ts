/** A music service the applet adds songs to, and its context id. */
export type ServiceId = "spotify" | "ytmusic";

export const SERVICE_IDS: readonly ServiceId[] = ["spotify", "ytmusic"];
/** The contexts of the music services, which never show an applet screen. */
export const MUSIC_CONTEXT_IDS: readonly string[] = SERVICE_IDS;
