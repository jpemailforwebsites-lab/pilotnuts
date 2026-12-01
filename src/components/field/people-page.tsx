import { useEffect, useRef, useState } from "react";
import { ChevronRight, Trash2, X } from "lucide-react";
import { initials } from "@/lib/field/account-menu";
import { decideRequest, inviteMember, personRecent, removeAccess, setMemberRole } from "@/lib/field/server";
import { readActiveFarmId } from "@/lib/field/account-scope";
import {
  activeToday,
  activityLine,
  avatarColor,
  inviteRole,
  memberChip,
  notEmailedLine,
  personEmailLine,
  requestWhen,
  ROLE_LINES,
  type PersonActivity,
} from "@/lib/field/people";
import { gmailComposeUrl, inviteCopyText, inviteMail, mailtoUrl } from "@/lib/field/invite-mail";
import type { BookRole } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";
import { localDayOf } from "@/lib/field/local-day";
import { Confirm } from "./panels";
import { useBackLayer } from "./use-back";
type Member = { user_id: string; role: string; display_name: string; email: string };
type Invite = { email: string; role: string; created_at?: string };
type RequestRow = { user_id: string; display_name: string; email: string; created_at: string };
function Avatar({ id, name, large }: { id: string; name: string; large?: boolean }) {
  return (
    <span className={large ? "pp-avatar is-lg" : "pp-avatar"} style={{ background: avatarColor(id) }}>
      {initials(name || id)}
    </span>
  );
}
function RoleList({ value, onChange }: { value: string; onChange: (role: BookRole) => void }) {
  return (
    <div className="am-card pp-roles">
      {ROLE_LINES.map((row) => (
        <button key={row.id} type="button" className="pp-role" aria-pressed={value === row.id} onClick={() => onChange(row.id)}>
          <i />
          <span><b>{row.label}</b><small>{row.line}</small></span>
        </button>
      ))}
    </div>
  );
}
export function PeopleScreen({
  admin,
  members,
  invites,
  requests,
  lastActive,
  ownerId,
  userId,
  farmPaid,
  farms,
  inviteFarmId,
  inviteFarmName,
  userName,
  onBack,
  onOpenPerson,
  onRefreshPeople,
}: {
  admin: boolean;
  members: Member[];
  invites: Invite[];
  requests?: RequestRow[];
  lastActive?: Record<string, PersonActivity>;
  ownerId?: string | null;
  userId?: string;
  farmPaid?: boolean | null;
  farms?: { id: string; name: string }[];
  inviteFarmId?: string;
  inviteFarmName?: string;
  userName?: string;
  onBack: () => void;
  onOpenPerson: (userId: string) => void;
  onRefreshPeople: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [role, setRole] = useState<BookRole>("editor");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const pending = admin ? (requests ?? []) : [];
  const [copied, setCopied] = useState<"" | "done" | "fail">("");
  const copyTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!open) {
      if (copyTimer.current !== null) {
        clearTimeout(copyTimer.current);
        copyTimer.current = null;
      }
      setCopied("");
    }
  }, [open]);
  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    };
  }, []);
  useBackLayer("pop", open, () => setOpen(false));
  const close = () => {
    setOpen(false);
    setEmail("");
    setSent(false);
    setNote("");
  };
  const openCompose = () => {
    setNote("");
    setEmail("");
    setRole("editor");
    setSent(false);
    setOpen(true);
  };
  const add = () => {
    inviteMember({ data: { email, role, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else {
        setSent(true);
        setNote("");
        onRefreshPeople();
      }
    });
  };
  const cancelInvite = (address: string) => {
    removeAccess({ data: { email: address, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else onRefreshPeople();
    });
  };
  const resend = (invite: Invite) => {
    setEmail(invite.email);
    setRole(inviteRole(invite.role));
    setSent(true);
    setNote("");
    setOpen(true);
  };
  const decide = (user: string, approve: boolean) => {
    decideRequest({ data: { userId: user, approve, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else onRefreshPeople();
    });
  };
  const roleName = ROLE_LINES.find((row) => row.id === role)?.label ?? "Editor";
  const paid = admin && farmPaid === true;
  const unpaid = admin && farmPaid === false;
  const mailDraft = () => {
    const id = readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") || (inviteFarmId ?? "");
    const name = (farms ?? []).find((farm) => farm.id === id)?.name || (id === inviteFarmId ? inviteFarmName ?? "" : "");
    return inviteMail({ to: email, inviter: userName, farm: name, farmId: id, host: window.location.host });
  };
  const draft = open && sent && paid ? mailDraft() : null;
  const copyInvite = (text: string) => {
    const finish = (state: "done" | "fail") => {
      setCopied(state);
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => {
        copyTimer.current = null;
        setCopied("");
      }, 1600);
    };
    try {
      navigator.clipboard.writeText(text).then(() => finish("done"), () => finish("fail"));
    } catch {
      finish("fail");
    }
  };
  return (
    <section className="fx-page am-page" aria-label="People">
      <header className="fx-bar">
        <button type="button" className="fx-back am-back" aria-label="Back" onClick={onBack}>‹ Data</button>
        <h1>People</h1>
      </header>
      <div className="fx-body">
        {pending.map((request) => {
          const name = request.display_name || request.email || "Person";
          const when = requestWhen(request.created_at);
          return (
            <article key={request.user_id} className="am-card pp-ask">
              <div className="pp-person">
                <Avatar id={request.user_id} name={name} />
                <span className="pp-who">
                  <b>{name}</b>
                  <span className="pp-sub">{when ? "Wants editor · " + when : "Wants editor"}</span>
                </span>
                <span className="am-chip is-quiet">Viewer</span>
              </div>
              <div className="pp-actions">
                <button type="button" className="pp-decline" onClick={() => decide(request.user_id, false)}>Decline</button>
                <button type="button" className="pp-approve" onClick={() => decide(request.user_id, true)}>Approve</button>
              </div>
            </article>
          );
        })}
        {paid ? (
          <button type="button" className="pp-invite" onClick={openCompose}>Invite</button>
        ) : null}
        {unpaid ? (
          <p className="pp-upgrade">Invites open once your farm is upgraded.</p>
        ) : null}
        <div className="am-card">
          {members.map((member) => {
            const name = member.display_name || member.email || "Person";
            const mail = personEmailLine(name, member.email);
            const line = activityLine(lastActive?.[member.user_id]);
            const owner = !!ownerId && member.user_id === ownerId;
            const body = (
              <>
                <Avatar id={member.user_id} name={name} />
                <span className="pp-who">
                  <b>{name}{member.user_id === userId ? <small className="pp-you">You</small> : null}</b>
                  {mail ? <span className="pp-sub">{mail}</span> : null}
                  {line ? <span className="pp-sub">{line}</span> : null}
                </span>
                <span className={owner ? "am-chip" : "am-chip is-quiet"}>{memberChip(owner, member.role)}</span>
                {admin ? <ChevronRight size={16} /> : null}
              </>
            );
            return admin ? (
              <button key={member.user_id} type="button" className="pp-person" onClick={() => onOpenPerson(member.user_id)}>
                {body}
              </button>
            ) : (
              <div key={member.user_id} className="pp-person">{body}</div>
            );
          })}
          {paid ? invites.map((invite) => (
            <div key={invite.email} className="pp-person">
              <span className="pp-avatar is-mail" aria-hidden="true">{invite.email.charAt(0).toUpperCase()}</span>
              <span className="pp-who">
                <b>{invite.email}</b>
                <span className="pp-sub">Invited</span>
              </span>
              <span className="pp-inv-acts">
                <button type="button" className="pp-textbtn" aria-label={"Resend " + invite.email} onClick={() => resend(invite)}>Resend</button>
                <button type="button" className="pp-textbtn" aria-label={"Cancel " + invite.email} onClick={() => cancelInvite(invite.email)}>Cancel</button>
              </span>
            </div>
          )) : null}
        </div>
        {note ? <p className="pp-note">{note}</p> : null}
      </div>
      {open ? (
        <div className="pp-scrim" onClick={close} role="presentation">
          <div className="pp-sheet" role="dialog" aria-label="Invite" onClick={(event) => event.stopPropagation()}>
            <span className="am-grab" aria-hidden="true" />
            <header className="pp-sheet-head">
              <h2>Invite</h2>
              <button type="button" className="pp-x" aria-label="Close" onClick={close}><X size={18} /></button>
            </header>
            <RoleList value={role} onChange={sent ? () => {} : setRole} />
            <label className="pp-email">
              <input aria-label="Email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} readOnly={sent} />
            </label>
            <p className="pp-hint">{sent ? notEmailedLine(email, window.location.host) : roleName + " starts when they sign in with this email."}</p>
            {draft ? (
              <div className="pp-mail-acts">
                <a className="pp-mail-act" href={gmailComposeUrl(draft)} target="_blank" rel="noopener noreferrer">Open in Gmail</a>
                <a className="pp-mail-act" href={mailtoUrl(draft)}>Other mail app</a>
                <button type="button" className={copied === "done" ? "pp-mail-act is-done" : "pp-mail-act"} aria-live="polite" onClick={() => copyInvite(inviteCopyText(draft))}>{copied === "done" ? "Copied" : copied === "fail" ? "Not copied" : "Copy invite"}</button>
              </div>
            ) : null}
            <button type="button" className="pp-add" disabled={!sent && !email.includes("@")} onClick={sent ? close : add}>{sent ? "Done" : "Invite"}</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
export function PersonScreen({
  userId,
  members,
  ownerId,
  selfId,
  lastActive,
  onBack,
  onRefreshPeople,
}: {
  userId: string;
  members: Member[];
  ownerId?: string | null;
  selfId?: string;
  lastActive?: Record<string, PersonActivity>;
  onBack: () => void;
  onRefreshPeople: () => void;
}) {
  const member = members.find((item) => item.user_id === userId);
  const name = member?.display_name || member?.email || "Person";
  const mail = personEmailLine(name, member?.email);
  const owner = !!ownerId && userId === ownerId;
  const self = !!selfId && userId === selfId;
  const activity = lastActive?.[userId];
  const [role, setRole] = useState<BookRole>(inviteRole(member?.role));
  const [rows, setRows] = useState<{ summary: string; created_at: string }[]>([]);
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    let dead = false;
    personRecent({ data: { userId, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((result) => {
      if (!dead && result.ok) setRows(result.rows.filter((row) => row.summary));
    }).catch(() => {
      if (!dead) setRows([]);
    });
    return () => { dead = true; };
  }, [userId]);
  const saveRole = (next: BookRole) => {
    setRole(next);
    setMemberRole({ data: { userId, role: next, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else onRefreshPeople();
    });
  };
  const remove = () => {
    setAsk(false);
    removeAccess({ data: { userId, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else {
        onRefreshPeople();
        onBack();
      }
    });
  };
  return (
    <section className="fx-page am-page" aria-label={name}>
      <header className="fx-bar">
        <button type="button" className="fx-back am-back" aria-label="Back" onClick={onBack}>‹ People</button>
      </header>
      <div className="fx-body">
        <div className="pp-hero">
          <Avatar id={userId} name={name} large />
          <div>
            <h2>{name}</h2>
            {mail ? <p>{mail}</p> : null}
            {activeToday(activity) ? <p className="pp-live">Active today</p> : null}
          </div>
        </div>
        {owner ? null : (
          <>
            <p className="am-k">Role</p>
            <RoleList value={role} onChange={saveRole} />
          </>
        )}
        {rows.length > 0 ? (
          <>
            <p className="am-k">Recent</p>
            <div className="am-card">
              {rows.map((row) => (
                <p key={row.created_at + "-" + row.summary} className="pp-recent">
                  <span>{row.summary}</span>
                  <em>{formatDay(localDayOf(row.created_at))}</em>
                </p>
              ))}
            </div>
          </>
        ) : null}
        {owner || self ? null : (
          <button type="button" className="pp-remove" onClick={() => setAsk(true)}>
            <Trash2 size={16} /> Remove access
          </button>
        )}
        {note ? <p className="pp-note">{note}</p> : null}
      </div>
      {ask ? (
        <Confirm
          title="Remove access?"
          body="They lose this farm. Their past work keeps their name."
          confirm="Remove"
          onCancel={() => setAsk(false)}
          onConfirm={remove}
        />
      ) : null}
    </section>
  );
}
