// The venue address shown under a venue's name. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { venueAddr } from "../lib/scheduling.ts";

test("an address that begins with the venue's name keeps everything after the name", () => {
  assert.equal(venueAddr("Mahnami Heritage Hotel", "Mahnami Heritage Hotel, near Aluva Main Post Office"), "near Aluva Main Post Office");
  assert.equal(venueAddr("Central School", "central school,  Thodupuzha"), "Thodupuzha");
  assert.equal(venueAddr("Town Hall,", "Town Hall - MG Road, Kochi"), "MG Road, Kochi");
  assert.equal(venueAddr("Town Hall", "Town Hall\nMG Road"), "MG Road");
});

test("an address that is only the name is not shown twice", () => {
  assert.equal(venueAddr("Vyttila", "Vyttila"), "");
  assert.equal(venueAddr("Town Hall", "Town Hall,"), "");
});

test("a name that runs on into more words is part of the address, which shows whole", () => {
  assert.equal(venueAddr("Town Hall", "Town Hall Road, Kochi"), "Town Hall Road, Kochi");
  assert.equal(venueAddr("Isha", "Ishana Nagar, Kochi"), "Ishana Nagar, Kochi");
});

test("any other address is unchanged; a missing one is empty", () => {
  assert.equal(venueAddr("Sarvodaya UP School", "Poovathur, Koipuram"), "Poovathur, Koipuram");
  assert.equal(venueAddr("", "MG Road"), "MG Road");
  assert.equal(venueAddr("Town Hall", null), "");
});
