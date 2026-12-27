---

name: ghost
description: Ghost is a GitHub-compatible code host. Use when a URL, git remote or host contains `ghost.procrastinator.fyi` (or another Ghost instance's `web.`/`api.` hosts), when the user mentions Ghost as where their code lives, or before cloning, reading or changing a repository, issue, pull request or release hosted on Ghost, or when the user wants stacked pull requests or `gh stack` against Ghost.
---

# Ghost

Ghost is a code host that speaks GitHub's API. Treat a Ghost repository like a GitHub Enterprise repository: use `git`, `gh`, and the GitHub REST and GraphQL APIs, pointed at Ghost's API host.

## Hosts

The hosted instance lives under `ghost.procrastinator.fyi`. Each subdomain has one job:

| Host                             | For                                                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `web.ghost.procrastinator.fyi`   | People in a browser. Pages are HTML for humans.                                                |
| `api.ghost.procrastinator.fyi`   | Every tool: `git` clone/fetch/push, `gh`, REST at `/api/v3`, GraphQL at `/api/graphql`.        |
| `docs.ghost.procrastinator.fyi`  | Reference for using Ghost.                                                                     |
| `learn.ghost.procrastinator.fyi` | Guides for contributing to Ghost's own source code. Read it only when working on Ghost itself. |

Self-hosted instances follow the same pattern: `web.<domain>` for people, `api.<domain>` for tools. Wherever this skill says `api.ghost.procrastinator.fyi`, use the instance's `api.` host.

## From a web URL to tools

A link the user pastes is usually a web URL. Translate it to the API host and act through tools:

| Web URL                                           | Tool form                                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `https://web.ghost.procrastinator.fyi/owner/repo` | `git clone https://api.ghost.procrastinator.fyi/owner/repo.git`, or `gh repo view -R api.ghost.procrastinator.fyi/owner/repo` |
| `…/owner/repo/issues/12`                          | `gh issue view 12 -R api.ghost.procrastinator.fyi/owner/repo`                                                                 |
| `…/owner/repo/pull/34`                            | `gh pr view 34 -R api.ghost.procrastinator.fyi/owner/repo`; `gh pr diff 34 -R …` for the changes                              |
| `…/owner/repo/blob/main/path`                     | clone, then read the file (the REST contents route is not served)                                                             |

Get repository content through `git` and `gh`. Fetching `web.` pages yields rendered HTML, so a repository rebuilt from it is incomplete and wrong; clone it instead. If a tool call fails, fix the tool call (host, auth, flags) rather than switching to the web pages.

Every `gh` command without a Ghost host goes to github.com. Name the host each time: `-R api.ghost.procrastinator.fyi/owner/repo` on repo commands, `--hostname api.ghost.procrastinator.fyi` on `gh api` (it ignores `-R`). Commands with neither flag, such as `gh repo create`, need `GH_HOST`. For a whole shell session, `export GH_HOST=api.ghost.procrastinator.fyi` covers all of them. `GH_HOST` cannot carry a port.

To publish a local repository as a new Ghost repository:

```sh
GH_HOST=api.ghost.procrastinator.fyi gh repo create owner/name --public
git remote add origin https://api.ghost.procrastinator.fyi/owner/name.git
git push -u origin main
```

## Authentication

Check first:

```sh
gh auth status --hostname api.ghost.procrastinator.fyi
```

When it reports no login, stop and ask the user to log in. Give them these commands to run themselves, because the login opens a browser and needs their approval:

```sh
gh auth login --hostname api.ghost.procrastinator.fyi --web
gh auth setup-git --hostname api.ghost.procrastinator.fyi
```

`gh` prints a one-time code and opens `https://web.ghost.procrastinator.fyi/device`, where the user signs in and approves. `setup-git` lets `git` push and clone private repositories with the same login. Continue once `gh auth status` shows them logged in.

Leave tokens to `gh`. Ask the user to run the login rather than to paste an API key into the chat. If the user prefers a key, they run `gh auth login --hostname api.ghost.procrastinator.fyi --with-token` themselves.

A private repository the login cannot read answers 404, as if it did not exist. When a repository the user says exists answers 404, ask whether the login has the `repo` scope (`gh auth refresh --hostname api.ghost.procrastinator.fyi --scopes repo`) or whether an organization restricts the app.

## Pushing and pull requests

After `git push`, Ghost prints `remote:` lines with the pull request URL and the `gh` command to open one. Follow them.

## Stacked pull requests

A stack is a chain of pull requests, each based on the branch of the one below it. Ghost serves the Stacks API that GitHub's `gh stack` extension uses, so the extension works unchanged:

```sh
export GH_HOST=api.ghost.procrastinator.fyi
gh extension install github/gh-stack
```

Use `gh stack init`, `add`, `submit`, `view`, `checkout`, `rebase`, `link`, `sync`, `merge` and `unstack` as on GitHub. `submit` pushes the branches, opens the pull requests and creates the stack. A stack holds at least two open requests, all in one repository; stacks across forks are not supported.

What to know before merging or editing a stack:

- **Merging merges everything below.** `gh stack merge`, and the web Merge button on a stacked request, merge that request and every unmerged request under it in one push, bottom up. It is all or nothing: one draft, closed, conflicting or ruleset-blocked request fails the whole group. Merging an upper request whose branch was not rebased onto the head of the one below is refused.
- **`PUT …/pulls/{n}/merge` and GraphQL `mergePullRequest` answer 405 on a stacked request.** Use `PUT …/pulls/{n}/merge-async` (answers 202, poll `GET …/merge-async/{uuid}`) or `gh stack merge`.
- **The base of a stacked request cannot change** with `gh pr edit --base` or `PATCH`. After the bottom request merges, Ghost retargets the next one to the stack's base itself.
- **Deleting the stack's base branch retargets the stack** to the default branch instead of closing its requests, as on GitHub. Deleting the head of an unmerged entry closes it and the request above it.
- **No server-side rebase.** Run `gh stack rebase`, then push.
- **Stacks take issue numbers**, so issue numbers skip them, as on GitHub. Concurrent changes to one stack can answer 409; retry.
- A pull request's REST `stack` field is `{ id, number, size, position, base }`, or `null`. GraphQL has `PullRequest.stack` and `stackEntry`, and the timeline carries the stack events. The `pull_request.stacked` webhook fires when a request joins a stack.

The web app shows a stack panel on each pull request page (add and unstack for writers, "Stack with…" on a request in no stack) and a "Stack 2 of 3" badge in the pull request list.

## What differs from GitHub

Most `gh` commands work. The gaps an agent hits most:

- `gh pr review` fails. Post the review over REST, with `event` set to `APPROVE`, `REQUEST_CHANGES` or `COMMENT`:

  ```sh
  gh api --hostname api.ghost.procrastinator.fyi repos/owner/repo/pulls/34/reviews \
    -f event=APPROVE -f body="Looks good"
  ```
- `gh issue create --attach` and `gh issue comment --attach` fail inside `gh`. Upload with `gh api` and embed the returned URL; the docs show the call.
- `gh release edit --tag` fails: Ghost cannot move a release to another tag. `gh pr edit --base` works, except on a stacked pull request, whose base belongs to its stack.
- `gh pr create --reviewer org/team` fails. Request users, or request the team with `gh api`.
- No milestones, projects, reactions, auto-merge or merge queue. `merge_action: merge_queue` answers 422. `gh pr checks` shows commit statuses and the check runs apps post.
- `gh issue delete` works for repository admins, and a deleted issue number is never reused. Pull requests cannot be deleted.
- `gh repo edit`, `gh repo rename`, `gh search issues` and `gh search prs` work; the last two search every repository the token can read. `gh repo edit --add-topic` fails: Ghost has no topics.
- Issue and pull request templates load from `.github/` or `.ghost/` in the repository.
- `gh api` with a relative path prepends `/api/v3/`. Pass a full URL for routes outside it, such as uploads.

For the full list of supported commands, routes and differences, read https://docs.ghost.procrastinator.fyi/github-cli before concluding something is unsupported.

## Other docs

- SSH keys and clone URLs: https://docs.ghost.procrastinator.fyi/ssh
- Commit and tag signing: https://docs.ghost.procrastinator.fyi/signing
- Git LFS: https://docs.ghost.procrastinator.fyi/git-lfs
- Submodules: https://docs.ghost.procrastinator.fyi/submodules
- Running your own instance: https://docs.ghost.procrastinator.fyi/self-hosting
- Building OAuth apps, webhooks or Ghost Apps: the `ghost-integrations` skill.
