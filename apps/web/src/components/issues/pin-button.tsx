"use client";

import { Pin, PinOff } from "lucide-react";
import { useAction } from "next-safe-action/hooks";
import { toast } from "sonner";

import { pinIssue, unpinIssue } from "@/components/issues/pin-actions";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** Pins an issue or pull request above its repository's list, or takes it off, from its own page. */
export function PinButton({
  username,
  repo,
  number,
  noun,
  pinned,
}: {
  username: string;
  repo: string;
  number: number;
  noun: "issue" | "pull request";
  pinned: boolean;
}) {
  const { execute, isPending } = useAction(pinned ? unpinIssue : pinIssue, {
    onError: ({ error }) =>
      toast.error(error.serverError ?? "Could not change the pin."),
  });
  const Icon = pinned ? PinOff : Pin;

  return (
    <Button
      variant="ghost"
      size="sm"
      className="justify-start self-start px-0 text-muted-foreground"
      disabled={isPending}
      onClick={() => execute({ username, repo, number })}
    >
      {isPending ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <Icon data-icon="inline-start" />
      )}
      {pinned ? "Unpin" : "Pin"} {noun}
    </Button>
  );
}
