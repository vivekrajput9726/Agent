/** Run with tsx (like the worker): reads a form through BrowserManager and prints the field count. */
import { readFormFields } from "@/automation/forms";
import { greenhouseLikeForm } from "../fixtures/forms";
import { serve, testBrowser } from "../browser";

async function main() {
  const srv = await serve({ "/": greenhouseLikeForm() });
  const browser = testBrowser();
  try {
    const page = await browser.newPage("probe");
    await page.goto(srv.base + "/");
    const fields = await readFormFields(page);
    console.log(JSON.stringify({ fields: fields.length }));
  } finally {
    await browser.closeAll();
    await srv.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
