"use client";

import { useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { canSendMessages } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import type { Contact, Deal, ContactNote, Tag } from "@/types";
import {
  Phone,
  Mail,
  Copy,
  Check,
  User,
  Tag as TagIcon,
  DollarSign,
  StickyNote,
  AlarmClock,
  Plus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { contactHandle } from "@/lib/whatsapp/wa-identity";
import { addContactTag, deleteContactTag } from "@/lib/contacts/tag-api";
import { DEALS_CHANGED_EVENT, SendToPipeline } from "@/components/inbox/send-to-pipeline";
import { useLeadSources } from "@/hooks/use-lead-sources";

interface ContactSidebarProps {
  contact: Contact | null;
  /** Chamado depois de salvar uma mudança no contato (ex.: "Não comercial"). */
  onContactChange?: (contact: Contact) => void;
}

export function ContactSidebar({ contact, onContactChange }: ContactSidebarProps) {
  const tSidebar = useTranslations("Inbox.sidebar");
  const dateLocale = getDateLocale(useLocale());
  const tThread = useTranslations("Inbox.messageThread");

  const { accountId, accountRole } = useAuth();
  const canManageContactTags = accountRole ? canSendMessages(accountRole) : false;
  const [copied, setCopied] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [tags, setTags] = useState<(Tag & { contact_tag_id: string })[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [savingTags, setSavingTags] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);
  const [remindAt, setRemindAt] = useState(""); // datetime-local, empty = plain note

  const fetchContactData = useCallback(async () => {
    if (!contact) return;

    const supabase = createClient();

    // Fetch deals, notes, and tags in parallel
    const [dealsRes, notesRes, tagsRes, allTagsRes] = await Promise.all([
      supabase
        .from("deals")
        .select("*, stage:pipeline_stages(*)")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_notes")
        .select("*")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_tags")
        .select("id, tag_id, tags(*)")
        .eq("contact_id", contact.id),
      supabase.from("tags").select("*").order("name"),
    ]);

    if (dealsRes.data) setDeals(dealsRes.data);
    if (notesRes.data) setNotes(notesRes.data);
    if (allTagsRes.data) setAllTags(allTagsRes.data as Tag[]);
    if (tagsRes.data) {
      const mapped = tagsRes.data
        .filter((ct: Record<string, unknown>) => ct.tags)
        .map((ct: Record<string, unknown>) => ({
          ...(ct.tags as Tag),
          contact_tag_id: ct.id as string,
        }));
      setTags(mapped);
    }
  }, [contact]);

  // Load on contact change. setContactData/setTags run inside async
  // Supabase callbacks, not synchronously in the effect body.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContactData();
  }, [fetchContactData]);

  // Refetch when "Enviar para pipeline" creates a deal for this contact.
  useEffect(() => {
    const onChanged = () => void fetchContactData();
    window.addEventListener(DEALS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(DEALS_CHANGED_EVENT, onChanged);
  }, [fetchContactData]);

  const handleToggleTag = useCallback(async (tagId: string) => {
    if (!contact || savingTags) return;
    const assignedTag = tags.find((tag) => tag.id === tagId);
    setSavingTags(true);
    try {
      if (assignedTag) await deleteContactTag(contact.id, tagId);
      else await addContactTag(contact.id, tagId);
      await fetchContactData();
    } catch (error) {
      console.error("Failed to update contact tags from inbox:", error);
      toast.error(
        error instanceof Error ? error.message : tSidebar("tagUpdateFailed"),
      );
    } finally {
      setSavingTags(false);
    }
  }, [contact, fetchContactData, savingTags, tags, tSidebar]);

  const { sources: leadSources } = useLeadSources();
  const [savingSource, setSavingSource] = useState(false);
  const changeSource = useCallback(
    async (id: string) => {
      if (!contact) return;
      const next = id || null;
      setSavingSource(true);
      const { error } = await createClient()
        .from("contacts")
        .update({ lead_source_id: next, lead_source_auto: false })
        .eq("id", contact.id);
      setSavingSource(false);
      if (error) {
        toast.error(tSidebar("leadSourceFailed"));
        return;
      }
      onContactChange?.({ ...contact, lead_source_id: next, lead_source_auto: false });
    },
    [contact, onContactChange, tSidebar],
  );

  const [savingFlag, setSavingFlag] = useState(false);
  const toggleNonCommercial = useCallback(async () => {
    if (!contact || savingFlag) return;
    const next = !contact.non_commercial;
    setSavingFlag(true);
    const { error } = await createClient()
      .from("contacts")
      .update({ non_commercial: next })
      .eq("id", contact.id);
    setSavingFlag(false);
    if (error) {
      toast.error(tSidebar("nonCommercialFailed"));
      return;
    }
    toast.success(next ? tSidebar("nonCommercialOn") : tSidebar("nonCommercialOff"));
    onContactChange?.({ ...contact, non_commercial: next });
  }, [contact, savingFlag, onContactChange, tSidebar]);

  const handleCopyPhone = useCallback(async () => {
    // Copies whatever the row displays — a BSUID-only contact has no
    // phone number to copy, but its @username still identifies them.
    const handle = contact ? contactHandle(contact) : '';
    if (!handle) return;
    await navigator.clipboard.writeText(handle);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    // Dep is the whole `contact` object (not `contact?.phone`) so the
    // React Compiler's inference agrees with the manual dep list —
    // fixes the `preserve-manual-memoization` lint error.
  }, [contact]);

  const handleAddNote = useCallback(async () => {
    if (!contact || !newNote.trim()) return;
    if (!accountId) return;
    setAddingNote(true);

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        contact_id: contact.id,
        account_id: accountId,
        user_id: user?.id,
        note_text: newNote.trim(),
        remind_at: remindAt ? new Date(remindAt).toISOString() : null,
      })
      .select()
      .single();

    if (!error && data) {
      setNotes((prev) => [data, ...prev]);
      setNewNote("");
      setRemindAt("");
      if (remindAt) toast.success("Lembrete criado");
    }
    setAddingNote(false);
  }, [contact, newNote, accountId, remindAt]);

  const handleToggleDone = useCallback(async (note: ContactNote) => {
    const doneAt = note.done_at ? null : new Date().toISOString();
    const { error } = await createClient()
      .from("contact_notes")
      .update({ done_at: doneAt })
      .eq("id", note.id);
    if (error) {
      toast.error("Falha ao atualizar o lembrete");
      return;
    }
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, done_at: doneAt } : n)));
  }, []);

  if (!contact) {
    return (
      <div className="flex h-full w-70 items-center justify-center border-l border-border bg-card">
        <p className="text-sm text-muted-foreground">{tThread("selectConversation")}</p>
      </div>
    );
  }

  const displayName = contact.name || contactHandle(contact);
  const initials = displayName.charAt(0).toUpperCase();

  return (
    <div className="flex h-full w-70 flex-col border-l border-border bg-card">
      <ScrollArea className="flex-1">
        <div className="p-4">
          {/* Contact Info */}
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-lg font-semibold text-foreground">
              {contact.avatar_url ? (
                <img
                  src={contact.avatar_url}
                  alt={displayName}
                  className="h-16 w-16 rounded-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
            <h3 className="mt-3 text-sm font-semibold text-foreground">
              {displayName}
            </h3>
            {contact.company && (
              <p className="text-xs text-muted-foreground">{contact.company}</p>
            )}
          </div>

          {/* Phone */}
          <div className="mt-4 space-y-2">
            <button
              onClick={handleCopyPhone}
              style={{ cursor: "pointer" }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
            >
              <Phone className="h-4 w-4 text-muted-foreground" />
              <span className="flex-1 text-left">
                {contactHandle(contact)}
              </span>
              {copied ? (
                <Check className="h-3 w-3 text-primary" />
              ) : (
                <Copy className="h-3 w-3 text-muted-foreground" />
              )}
            </button>

            {contact.email && (
              <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">{contact.email}</span>
              </div>
            )}
          </div>

          {/* Origem do lead (migration 080) */}
          <div className="mt-3 space-y-1 px-1">
            <label htmlFor="lead-source" className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>{tSidebar("leadSource")}</span>
              {contact.lead_source_auto && contact.lead_source_id && (
                <span className="text-[10px] font-normal text-primary">{tSidebar("leadSourceAuto")}</span>
              )}
            </label>
            <select
              id="lead-source"
              value={contact.lead_source_id ?? ""}
              onChange={(e) => void changeSource(e.target.value)}
              disabled={!canManageContactTags || savingSource}
              className={cn(
                "h-9 w-full rounded-lg border bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60",
                contact.lead_source_id ? "border-border text-foreground" : "border-amber-500/60 text-muted-foreground",
              )}
            >
              <option value="">{tSidebar("leadSourceNone")}</option>
              {leadSources.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.name}
                </option>
              ))}
            </select>
          </div>

          {/* Não comercial (migration 078) */}
          {canManageContactTags && (
            <button
              type="button"
              role="switch"
              aria-checked={!!contact.non_commercial}
              disabled={savingFlag}
              onClick={toggleNonCommercial}
              className={cn(
                "mt-3 flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:opacity-60",
                contact.non_commercial
                  ? "border-amber-500/60 bg-amber-500/10 text-foreground"
                  : "border-border text-muted-foreground hover:bg-muted",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "relative h-5 w-9 shrink-0 rounded-full transition-colors",
                  contact.non_commercial ? "bg-amber-500" : "bg-muted-foreground/30",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
                    contact.non_commercial ? "left-4.5" : "left-0.5",
                  )}
                />
              </span>
              <span className="flex-1">
                <span className="block font-medium">{tSidebar("nonCommercial")}</span>
                <span className="block text-xs text-muted-foreground">{tSidebar("nonCommercialHint")}</span>
              </span>
            </button>
          )}

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Tags */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <TagIcon className="h-3 w-3" />
                {tSidebar("tags")}
              </div>
              {canManageContactTags && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    disabled={savingTags}
                    style={{ cursor: savingTags ? "not-allowed" : "pointer" }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
                  >
                    <Plus className="h-3 w-3" />
                    {tSidebar("addTags")}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 border-border bg-popover">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-xs text-muted-foreground">
                        {tSidebar("availableTags")}
                      </DropdownMenuLabel>
                      {allTags.length === 0 ? (
                        <DropdownMenuItem disabled className="text-xs text-muted-foreground">
                          {tSidebar("noAvailableTags")}
                        </DropdownMenuItem>
                      ) : (
                        allTags.map((tag) => (
                          <DropdownMenuCheckboxItem
                            key={tag.id}
                            checked={tags.some((assigned) => assigned.id === tag.id)}
                            onCheckedChange={() => void handleToggleTag(tag.id)}
                            disabled={savingTags}
                            style={{ cursor: savingTags ? "default" : "pointer" }}
                            className="text-sm text-popover-foreground"
                          >
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: tag.color }}
                            />
                            <span className="truncate">{tag.name}</span>
                          </DropdownMenuCheckboxItem>
                        ))
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noTags")}</p>
              ) : (
                tags.map((tag) => (
                  <span
                    key={tag.contact_tag_id}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: `${tag.color}20`,
                      color: tag.color,
                    }}
                  >
                    <span>{tag.name}</span>
                    {canManageContactTags && (
                      <button
                        type="button"
                        aria-label={tSidebar("removeTag", { tag: tag.name })}
                        title={tSidebar("removeTag", { tag: tag.name })}
                        onClick={() => void handleToggleTag(tag.id)}
                        disabled={savingTags}
                        style={{ cursor: savingTags ? "default" : "pointer" }}
                        className="rounded-full opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Active Deals */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <DollarSign className="h-3 w-3" />
              {tSidebar("deals")}
              {contact ? (
                <SendToPipeline
                  contact={contact}
                  className="ml-auto h-6 normal-case tracking-normal"
                />
              ) : null}
            </div>
            <div className="mt-2 space-y-2">
              {deals.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noDeals")}</p>
              ) : (
                deals.map((deal) => (
                  <div
                    key={deal.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="text-sm font-medium text-foreground">
                      {deal.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {deal.currency ?? "$"}
                        {deal.value.toLocaleString()}
                      </span>
                      {deal.stage && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: `${deal.stage.color}20`,
                            color: deal.stage.color,
                          }}
                        >
                          {deal.stage.name}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Notes */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <StickyNote className="h-3 w-3" />
              {tSidebar("notes")}
            </div>
            <div className="mt-2">
              <div className="flex gap-2">
                <textarea
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder={tSidebar("addNotePlaceholder")}
                  rows={2}
                  className="flex-1 resize-none rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
                />
                <Button
                  size="sm"
                  className="h-auto bg-primary px-2 hover:bg-primary/90"
                  onClick={handleAddNote}
                  disabled={!newNote.trim() || addingNote}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </div>
              <label className="mt-1.5 flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
                <AlarmClock className="h-3 w-3 shrink-0" />
                <span className="shrink-0">Lembrar em</span>
                <input
                  type="datetime-local"
                  value={remindAt}
                  onChange={(e) => setRemindAt(e.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-border bg-muted px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary/50"
                />
                {remindAt ? (
                  <button type="button" onClick={() => setRemindAt("")} aria-label="Sem lembrete">
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
              </label>

              <div className="mt-2 space-y-2">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className={cn(
                      "rounded-lg bg-muted px-3 py-2",
                      note.remind_at && !note.done_at && "border-l-2 border-primary",
                    )}
                  >
                    {note.remind_at ? (
                      <div className="mb-1 flex items-center gap-1.5 text-[11px]">
                        <AlarmClock
                          className={cn(
                            "h-3 w-3",
                            note.done_at
                              ? "text-muted-foreground"
                              : new Date(note.remind_at).getTime() < Date.now()
                                ? "text-red-400"
                                : "text-primary",
                          )}
                        />
                        <span className={cn(note.done_at ? "text-muted-foreground line-through" : "text-foreground")}>
                          {format(new Date(note.remind_at), "PP HH:mm", { locale: dateLocale })}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleToggleDone(note)}
                          className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
                        >
                          <Check className="h-3 w-3" />
                          {note.done_at ? "Reabrir" : "Concluir"}
                        </button>
                      </div>
                    ) : null}
                    <p
                      className={cn(
                        "whitespace-pre-wrap text-xs text-muted-foreground",
                        note.done_at && "line-through opacity-70",
                      )}
                    >
                      {note.note_text}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {format(new Date(note.created_at), "PP HH:mm", { locale: dateLocale })}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
