import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/components/auth/reauthentication", () => ({
  ReauthenticationAction: () => <p>Sign in again</p>,
}));

const { OauthApproval } = await import("./oauth-approval");

const render = (needsReauthentication: boolean) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <OauthApproval
        scopes={["repo"]}
        user={{ name: "Ada", email: "ada@example.com" }}
        approveLabel="Authorize"
        denyLabel="Cancel"
        isApproving={false}
        isDenying={false}
        needsReauthentication={needsReauthentication}
        onApprove={() => {}}
        onDeny={() => {}}
      />
    </QueryClientProvider>,
  );

test("offers to approve or deny", () => {
  const html = render(false);
  expect(html).toContain("Authorize");
  expect(html).toContain("Cancel");
  expect(html).not.toContain("Sign in again");
});

test("asks for a new sign-in in place of the approval once the API wanted one", () => {
  const html = render(true);
  expect(html).toContain("Sign in again");
  expect(html).not.toContain("Authorize");
});
