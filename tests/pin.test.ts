import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRecoveryEmailUrls,
  createPinRecord,
  maskEmail,
  validatePinFormat,
  verifyPinAgainstRecord,
  verifyRecoveryCodeAgainstRecord,
} from "../src/core/pin.ts";

test("app lock PIN supports 4-digit and 6-digit salted hashing and email recovery verification", async () => {
  assert.equal(validatePinFormat("2580", 4), true);
  assert.equal(validatePinFormat("258", 4), false);
  assert.equal(validatePinFormat("123456", 6), true);
  assert.equal(validatePinFormat("12a456", 6), false);

  const { record, recoveryCode } = await createPinRecord({
    pin: "2580",
    length: 4,
    recoveryEmail: "khatrimkashif@gmail.com",
  });
  assert.equal(record.length, 4);
  assert.ok(!record.hash.includes("2580"));
  assert.match(recoveryCode, /^FOLIO-[0-9A-F]{4}-[0-9A-F]{4}$/);

  assert.equal(await verifyPinAgainstRecord("2580", record), true);
  assert.equal(await verifyPinAgainstRecord("9999", record), false);
  assert.equal(await verifyPinAgainstRecord("258012", record), false);

  assert.equal(await verifyRecoveryCodeAgainstRecord(recoveryCode, record), true);
  assert.equal(await verifyRecoveryCodeAgainstRecord("FOLIO-0000-0000", record), false);

  assert.equal(maskEmail("khatrimkashif@gmail.com"), "kh***********@gmail.com");
  const urls = buildRecoveryEmailUrls({
    email: "khatrimkashif@gmail.com",
    recoveryCode,
  });
  assert.ok(urls.gmailUrl.includes("authuser=khatrimkashif%40gmail.com"));
  assert.ok(urls.mailtoUrl.startsWith("mailto:khatrimkashif%40gmail.com"));

  // 6-digit PIN
  const pin6 = await createPinRecord({ pin: "123456", length: 6 });
  assert.equal(await verifyPinAgainstRecord("123456", pin6.record), true);
  assert.equal(await verifyPinAgainstRecord("123457", pin6.record), false);
});
