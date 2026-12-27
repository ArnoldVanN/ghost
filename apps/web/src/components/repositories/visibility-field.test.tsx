import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { VisibilityField } from "./visibility-field";

const publicOption = (privateParent?: boolean) =>
  renderToStaticMarkup(
    <VisibilityField
      id="v"
      value="private"
      onChange={() => {}}
      privateParent={privateParent}
    />,
  ).match(/<button[^>]*id="v-public"[^>]*>/)?.[0];

test("offers both visibilities", () => {
  expect(publicOption()).toBeDefined();
  expect(publicOption()).not.toContain(' disabled=""');
});

test("does not offer to make a fork of a private repository public", () => {
  expect(publicOption(true)).toContain(' disabled=""');
});
