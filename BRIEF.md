# Project Brief — Sales & Inventory Management System

**Prepared for:** Mr. Selzing Musa
**Prepared by:** Mr. Ayodeji Kayode-Edwards
**Date:** 1 October 2026
**Status:** Draft v1 — awaiting client feedback
**Budget:** ₦150,000 (one hundred and fifty thousand naira)

---

## 1. Overview

A sales and inventory management system for a tissue/paper-products business. The system records **stock coming in**, **stock going out**, and **every sale**, and keeps a **detailed, accountable record** of who did what — which staff member entered stock, who sold which items, what is selling fastest, what is running low, and how the business is performing over time.

The system has two sides that work together:

- **The shop app (local):** A Windows program used by salespeople for day-to-day work — recording sales, receiving new stock, and issuing receipts. It runs **on the shop computer and works fully offline**, so a poor internet connection never stops a sale. It quietly uploads its data to the cloud whenever a connection is available.
- **The admin dashboard (remote):** A secure website the owner/admin can open from **anywhere** to see live records, reports, and staff activity — without being physically present at the shop.

---

## 2. Goals

1. Replace manual/paper record-keeping with a fast, reliable digital system.
2. Keep an accurate, always-up-to-date count of stock on hand.
3. Make every transaction **accountable** — tied to a named staff member and a timestamp.
4. Give the owner **remote visibility** into sales and inventory at any time.
5. Keep running costs at **₦0/month** by using free hosting tiers.
6. Work **reliably offline** — the shop never stops because the internet is down.

---

## 3. Users & Roles

| Role | Where they work | What they can do |
|---|---|---|
| **Salesperson** | Shop computer (local app) | Record sales, issue receipts, look up stock and prices. Has a **Data-Entry mode** for receiving/entering new stock. Cannot edit history or see full business reports. |
| **Admin / Owner** | Anywhere (web dashboard) | Everything the salesperson can see, **plus** full reports, staff activity, stock adjustments, managing products and staff accounts, and remote oversight. |

> A single salesperson account can switch between **Sell mode** and **Data-Entry (stock-in) mode**.

---

## 4. Core Features — v1 Scope

### 4.1 Stock Entry (Stock In)
- Receive new stock into inventory (product, quantity, cost price, supplier/note, date).
- Automatically increases the quantity on hand.
- Records **who entered the stock** and **when**.

### 4.2 Stock Exit (Non-sale removals)
- Record stock leaving for reasons other than a sale: damage, returns to supplier, internal use, corrections.
- Every exit has a reason and is tied to a staff member and timestamp.

### 4.3 Sales
- Record a sale: one or more items, quantities, and prices.
- Automatically **decreases stock on hand**.
- Generates a **receipt** that can be **printed or shared** (e.g. as PDF).
- Records **who sold**, **what**, **how much**, and **when**.

### 4.4 Products
- Maintain a product list (name, category, selling price, cost price, low-stock threshold).
- Flag products that have dropped **below their low-stock threshold**.

### 4.5 Detailed Record-Keeping & Reports (Admin)
This is the heart of the system — full accountability and insight:
- **Sales reports:** by day, week, month, and custom date range.
- **Best/worst sellers:** what sold the most and the least, by quantity and by revenue.
- **Staff performance:** sales per salesperson; stock entered per staff member.
- **Stock ledger:** a complete history of every stock movement (in, out, sold) with who/what/when.
- **Current inventory:** live quantity on hand per product, with low-stock alerts.
- **Revenue & profit snapshot:** revenue, cost of goods, and gross margin for a period.
- **Activity log:** an audit trail of key actions for accountability.

### 4.6 Offline-first & Sync
- The shop app stores all data locally and works with **no internet**.
- When a connection is available, it syncs **automatically on an interval** (and on demand) so the admin dashboard stays current.
- Sync is one-way-safe: nothing is lost if the connection drops mid-sync.

### 4.7 Accounts & Security
- Password-protected login for salespeople (local) and admin (remote).
- Role-based access — salespeople can't see or change what they shouldn't.
- Data is transmitted securely to the cloud.

---

## 5. How It Works (Plain-Language Architecture)

```
   SHOP COMPUTER (offline-capable)                         CLOUD (free tier)                     ANYWHERE
 ┌──────────────────────────────┐        sync on        ┌────────────────────┐              ┌──────────────────┐
 │  Windows Desktop App          │  ── interval/online ─▶ │  Cloud database &   │ ── secure ──▶ │  Admin Dashboard  │
 │  • Sell mode                  │                        │  sync service       │     login     │  (web, remote)    │
 │  • Data-entry (stock-in) mode │ ◀── config/updates ──  │  (Cloudflare)       │              │  reports & records │
 │  • Local database (works      │                        └────────────────────┘              └──────────────────┘
 │    with no internet)          │
 └──────────────────────────────┘
```

- The **desktop app** is the source of truth for the shop and never depends on the internet to make a sale.
- The **cloud** receives synced data and serves it to the admin.
- The **admin dashboard** is just a secure website — open it on a phone or laptop from anywhere.

---

## 6. Technology & Hosting

Chosen to be robust, free to run, and easy to push updates to:

| Layer | Technology | Why |
|---|---|---|
| Desktop app | Tauri (lightweight native app) + modern web UI | Small, fast Windows installer; offline-capable; far lighter than Electron. |
| Local storage | SQLite (on the shop PC) | Reliable, battle-tested local database; works fully offline. |
| Cloud backend | **Cloudflare Workers** | Generous free tier; globally fast; easy to deploy updates. |
| Cloud database | **Cloudflare D1** (SQLite at the edge) | Free tier; same database engine as local, which simplifies sync. |
| Admin dashboard | **Cloudflare Pages** (web app) | Free hosting; instant global access; push updates with one command. |

**Running cost: ₦0/month** on free tiers for the expected volume of a single shop. (If the business grows far beyond free-tier limits in future, paid tiers start low and can be discussed then.)

---

## 7. Deliverables

1. **Windows desktop app** (installer) for salespeople, with Sell and Data-Entry modes — offline-capable.
2. **Cloud sync service** (Cloudflare Workers + D1).
3. **Admin web dashboard** (Cloudflare Pages) with the reports listed in section 4.5.
4. **Admin and salesperson accounts** set up and ready.
5. **Short user guide** (how to sell, receive stock, read reports) — 2–4 pages.
6. **Handover**: source code, deployment, and a walkthrough session.

---

## 8. Timeline & Milestones

Estimated **4–6 weeks** from approval, depending on feedback turnaround.

| Milestone | What's delivered | Approx. |
|---|---|---|
| M1 — Setup & design | Project setup, data model, UI sketch approved | Week 1 |
| M2 — Shop app core | Products, stock-in, sales + receipts, offline storage | Weeks 2–3 |
| M3 — Cloud & sync | Cloud database, auto-sync, admin login | Week 4 |
| M4 — Admin dashboard | Reports, staff activity, low-stock alerts | Week 5 |
| M5 — Testing & handover | Bug-fixing, user guide, walkthrough, deployment | Week 6 |

---

## 9. Cost

**Total: ₦150,000** (fixed price for the v1 scope above).

| Item | Amount (₦) |
|---|---:|
| Design & setup (data model, UI, project scaffolding) | 25,000 |
| Shop desktop app (sales, receipts, stock-in/out, offline) | 55,000 |
| Cloud sync + admin dashboard & reports | 50,000 |
| Testing, user guide, deployment & handover | 20,000 |
| **Total** | **150,000** |

- **Hosting:** ₦0/month on free tiers (no recurring cost for v1).
- Price covers the v1 scope defined in this brief. New features requested after approval are quoted separately (see section 11).

### Suggested payment schedule
- **50% (₦75,000)** on approval to begin.
- **50% (₦75,000)** on delivery and handover.

---

## 10. Assumptions

- **One shop/location** for v1. The system will be built so multiple locations can be added later (see section 11).
- One shared shop computer running **Windows 10/11**; the shop PC is the device salespeople use.
- Internet is **not always available at the shop** — this is expected and handled by offline mode.
- The product catalogue and starting stock counts will be provided by the client (or entered together during setup).
- Receipts are **printed to a normal/A-series printer or shared as PDF** — no special thermal-printer or barcode hardware in v1.
- Payments are recorded as cash/transfer **notes on the sale** — the system does not connect to any bank or payment gateway in v1.

---

## 11. Out of Scope for v1 — Future Improvements

Deliberately left out of v1 to stay on budget; each can be added later as a paid enhancement:

- **Barcode scanning** and a full point-of-sale hardware setup (scanner, cash drawer, thermal receipt printer).
- **Multiple shop locations** rolling up into one admin view.
- **Supplier management & purchase orders** (reordering workflow).
- **Customer records & credit/debt tracking.**
- **Online/payment-gateway integration** (card/transfer confirmation).
- **Automated WhatsApp/SMS/email** low-stock or daily-sales alerts.
- **Expense tracking** for fuller profit/loss reporting.
- **Mobile app** version of the salesperson tool.
- **Multi-currency** or tax/VAT handling.

> These are noted here so the client can see the growth path. They are **not** included in the ₦150,000 and would be quoted individually.

---

## 12. What We Need From You (Client)

To start and to keep things moving:
1. Approval of this brief (or feedback/changes).
2. First payment to begin.
3. Your product list with selling prices (a spreadsheet or photos of your current list is fine).
4. The names of staff who will have accounts, and who should be admin.
5. Confirmation of the shop computer (Windows version) the app will run on.

---

## 13. Notes & Open Questions for the Client

_Use this section to capture the client's feedback._

- [ ] Any must-have report or field we've missed?
- [ ] Do you want the receipt to show a business name/logo? Please provide it.
- [ ] How many salespeople will use the shop app?
- [ ] Is cash the only payment method, or also bank transfer? (We'll add a simple label either way.)

---

_This is a draft for discussion. Nothing here is final until approved — please mark it up freely._
