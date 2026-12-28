/**
 * Run once to populate starter directory listings:
 *   npm run db:seed-directory
 *
 * Seeds a handful of well-known, real trucking-industry service providers
 * (not carriers) across the existing SERVICE_CATEGORIES, so the public
 * /directory page isn't empty at launch. Safe to re-run — skips rows that
 * already exist by name.
 */

import { db } from "./db.js";

const PROVIDERS = [
  { name: "Samsara", category: "ELD & Telematics", description: "Fleet telematics, ELD compliance, and dashcam safety platform used by fleets of all sizes.", website_url: "https://www.samsara.com", city: "San Francisco", state: "CA", featured: 1 },
  { name: "Motive", category: "ELD & Telematics", description: "AI-powered ELD, dashcams, and fleet management software for trucking operations.", website_url: "https://gomotive.com", city: "San Francisco", state: "CA", featured: 1 },
  { name: "TriumphPay", category: "Factoring & Finance", description: "Freight payments network and invoice factoring built for carriers and brokers.", website_url: "https://www.triumphpay.com", city: "Dallas", state: "TX", featured: 1 },
  { name: "RTS Financial", category: "Factoring & Finance", description: "Invoice factoring, fuel cards, and back-office support for owner-operators and small fleets.", website_url: "https://www.rtsfinancial.com", city: "Overland Park", state: "KS", featured: 0 },
  { name: "Progressive Commercial", category: "Insurance", description: "Commercial truck insurance for owner-operators and fleets, including physical damage and cargo coverage.", website_url: "https://www.progressivecommercial.com", city: "Mayfield Village", state: "OH", featured: 1 },
  { name: "DAT Freight & Analytics", category: "Load Boards & Freight Matching", description: "Load board and freight market data used to find and price loads nationwide.", website_url: "https://www.dat.com", city: "Beaverton", state: "OR", featured: 1 },
  { name: "Truckstop.com", category: "Load Boards & Freight Matching", description: "Load board, rate insights, and carrier compliance tools for the spot freight market.", website_url: "https://truckstop.com", city: "Boise", state: "ID", featured: 0 },
  { name: "J. J. Keller & Associates", category: "Safety & Compliance Training", description: "DOT compliance resources, driver training, and safety management programs for fleets.", website_url: "https://www.jjkeller.com", city: "Neenah", state: "WI", featured: 1 },
  { name: "PrePass", category: "Safety & Compliance Training", description: "Weigh station bypass and safety/compliance network used by fleets across the U.S.", website_url: "https://www.prepass.com", city: "Phoenix", state: "AZ", featured: 0 },
  { name: "Pilot Flying J", category: "Fuel Cards", description: "Nationwide truck stop network with fleet fuel cards, discounts, and driver amenities.", website_url: "https://www.pilotflyingj.com", city: "Knoxville", state: "TN", featured: 1 },
  { name: "EFS (Electronic Funds Source)", category: "Fuel Cards", description: "Fleet fuel cards, factoring, and payment solutions for trucking companies.", website_url: "https://www.efsllc.com", city: "Tulsa", state: "OK", featured: 0 },
  { name: "HireRight", category: "Background Checks & Drug Testing", description: "DOT-compliant background checks, drug & alcohol testing, and driver qualification file management.", website_url: "https://www.hireright.com", city: "Nashville", state: "TN", featured: 0 },
  { name: "Fleet Sentry", category: "Safety & Compliance Training", description: "Outsourced compliance service that works inside the ELD system you already run (no hardware swap) — 24/7 HOS monitoring, daily logbook scrubbing, and DOT audit preparation.", website_url: "https://fleetsentry.co?utm_source=truckdriverjobs&utm_medium=directory&utm_campaign=directory-listing", city: "", state: "", featured: 1 },
];

const insert = db.prepare(`
  INSERT INTO service_providers (name, category, description, website_url, city, state, featured, status)
  VALUES (@name, @category, @description, @website_url, @city, @state, @featured, 'active')
`);

const existsStmt = db.prepare(`SELECT id FROM service_providers WHERE name = ?`);

let added = 0;
for (const p of PROVIDERS) {
  if (existsStmt.get(p.name)) continue;
  insert.run(p);
  added++;
}

console.log(`✅ Directory seed complete — added ${added} new listing(s), ${PROVIDERS.length - added} already existed.`);
