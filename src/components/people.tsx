import { memo, useCallback, useMemo } from "react";
import { VirtualList } from "hacklet/sdk/react";
import { profileUrl, type PersonRow } from "../model";
import { profileKey } from "../shared/feeds";
import { useData } from "../ui/data";
import { tap } from "../ui/press";
import { useWrite } from "./post";
import { Avatar, useOpenUrl, Verified } from "./ui";

const FOLLOWING = /^(Following|Requested)$/;

/** A row's Follow button. The page module clicks Instagram's own button for that account, once it proves it is the only one. */
export function FollowButton({ user, id, label, context }: { user: string; id?: string | null; label: string; context: string }) {
  const follow = useWrite("follow", profileKey(user), id, FOLLOWING.test(label), context);
  if (label === "Message" || label === "Remove") return null;
  return <>
    <button type="button" className={follow.shown ? "small secondary" : "small primary"} data-unconfirmed={follow.uncertain || undefined} aria-pressed={follow.shown}
      onClick={event => { event.stopPropagation(); follow.toggle(); }}>
      {follow.busy || follow.shown !== FOLLOWING.test(label) ? (follow.shown ? follow.requested ? "Requested" : "Following" : "Follow") : label}
    </button>
  </>;
}

/** A list of accounts, drawn only near the visible area. A row opens the profile on the finger's lift. */
export function PeopleList({ id, people, context, virtual = true }: { id: string; people: readonly PersonRow[]; context: string; virtual?: boolean }) {
  const byUser = useMemo(() => new Map(people.map(person => [person.user, person])), [people]);
  const keys = useMemo(() => people.map(person => person.user), [people]);
  const render = useCallback((user: string) => {
    const person = byUser.get(user);
    return person ? <Person person={person} context={context} /> : null;
  }, [byUser, context]);
  if (!virtual) return <div className="rows">{people.map(person => <Person key={person.user} person={person} context={context} />)}</div>;
  return <VirtualList id={id} className="rows" keys={keys} estimateHeight={72} renderItem={render} />;
}

const Person = memo(function Person({ person, context }: { person: PersonRow; context: string }) {
  const open = useOpenUrl();
  const alt = useData().known.profile(person.user)?.avatar;
  return <div className="row" role="link" tabIndex={0} {...tap(() => open(profileUrl(person.user)))}>
    <Avatar src={person.avatar ?? alt ?? null} alternate={alt} size={52} name={person.user} />
    <div className="row-text">
      <p className="username">{person.user}{person.verified && <Verified />}</p>
      {person.name && <p className="muted">{person.name}</p>}
    </div>
    {person.button && <FollowButton user={person.user} id={person.id} label={person.button} context={context} />}
  </div>;
});

