/**
 * What the applet has already seen of posts and profiles, so a tap draws its destination at once:
 * a post opened from Home shows its card while its own page loads, one opened from a grid shows
 * its picture, and a profile opened from a post shows its name and picture. Memory only, bounded,
 * and cleared when Instagram shows another account.
 */
import type { GridItem, PersonRow, PostView, ProfileHeader } from "../model.ts";
import { preferredAvatar } from "../model.ts";
import { profileKey } from "../shared/feeds.ts";

/** Entries kept per table; the oldest go first. */
const KEEP = 400;

/** What a profile's header can show before its page answers. */
export type ProfileSeed = Pick<ProfileHeader, "user" | "avatar" | "verified"> & { name: string | null };

function table<V>() {
  const map = new Map<string, V>();
  return {
    size: () => map.size,
    get: (key: string) => map.get(key) ?? null,
    set(key: string, value: V) {
      map.delete(key);
      map.set(key, value);
      if (map.size > KEEP) map.delete(map.keys().next().value!);
    },
    clear: () => map.clear(),
  };
}

export interface Known {
  sizes(): { posts: number; tiles: number; profiles: number };
  post(code: string): PostView | null;
  tile(code: string): GridItem | null;
  profile(user: string): ProfileSeed | null;
  learnPosts(posts: readonly PostView[]): void;
  learnTiles(items: readonly GridItem[]): void;
  learnProfile(header: ProfileHeader): void;
  learnPeople(rows: readonly PersonRow[]): void;
  clear(): void;
}

export function createKnown(): Known {
  const posts = table<PostView>();
  const tiles = table<GridItem>();
  const profiles = table<ProfileSeed>();
  const seed = (seed: ProfileSeed) => {
    const key = profileKey(seed.user);
    const had = profiles.get(key);
    profiles.set(key, { ...seed, avatar: preferredAvatar(seed.avatar, had?.avatar), name: seed.name ?? had?.name ?? null });
  };
  return {
    sizes: () => ({ posts: posts.size(), tiles: tiles.size(), profiles: profiles.size() }),
    post: code => posts.get(code),
    tile: code => tiles.get(code),
    profile: user => profiles.get(profileKey(user)),
    learnPosts(list) {
      for (const post of list) {
        posts.set(post.code, post);
        const previous = profiles.get(profileKey(post.user))?.avatar;
        seed({ user: post.user, avatar: preferredAvatar(previous, post.alternateAvatar, post.avatar), verified: post.verified, name: null });
      }
    },
    learnTiles(list) { for (const item of list) tiles.set(item.code, item); },
    learnProfile: header => seed({ user: header.user, avatar: header.avatar, verified: header.verified, name: header.name }),
    learnPeople(rows) { for (const row of rows) seed({ user: row.user, avatar: row.avatar, verified: row.verified, name: row.name }); },
    clear() { posts.clear(); tiles.clear(); profiles.clear(); },
  };
}

/**
 * A post card drawn from a grid tile while the post's page loads: its picture and kind, no counts
 * and no live controls (the screen draws it as a seed).
 */
export function postFromTile(tile: GridItem, user: string | null): PostView {
  return {
    code: tile.code, url: tile.url, kind: tile.kind, user: user ?? "", avatar: null, verified: false,
    subtitle: null, subtitleUrl: null, suggested: false,
    images: tile.src ? [{ src: tile.src, alt: tile.alt }] : [], slides: tile.carousel ? 2 : 1, video: tile.video, poster: tile.src,
    likes: null, comments: null, reposts: null, shares: null, liked: false, saved: false,
    caption: [], excerpt: false, time: null, dateTime: null, allComments: null,
  };
}
