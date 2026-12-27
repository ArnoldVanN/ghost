"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { actionClient } from "@/lib/action-client";
import { callApi } from "@/lib/api/server";

const target = z.object({
  username: z.string(),
  repo: z.string(),
  number: z.number(),
});

/** Pull requests too: they share the issues' numbers and this route. The pins show on the lists and on the thread's own page, so everything under the repository is read again. */
export const pinIssue = actionClient
  .inputSchema(target.extend({ position: z.number().optional() }))
  .action(async ({ parsedInput: { username, repo, number, position } }) => {
    await callApi((client) =>
      client.PUT("/api/repositories/{username}/{repo}/issues/{number}/pin", {
        params: { path: { username, repo, number } },
        body: { position },
      }),
    );
    revalidatePath(`/${username}/${repo}`, "layout");
  });

export const unpinIssue = actionClient
  .inputSchema(target)
  .action(async ({ parsedInput: { username, repo, number } }) => {
    await callApi((client) =>
      client.DELETE("/api/repositories/{username}/{repo}/issues/{number}/pin", {
        params: { path: { username, repo, number } },
      }),
    );
    revalidatePath(`/${username}/${repo}`, "layout");
  });
