# Project Brief — Sales & Inventory Management System

**Prepared for:** Timsur Farms (c/o Mr. Selzing Musa)
**Prepared by:** Mr. Ayodeji Kayode-Edwards
**Date:** 1 October 2026
**Status:** v1 — scope confirmed with client (1 Oct 2026)
**Budget:** ₦100,000 (one hundred thousand naira)

---

## 1. Overview

A sales and inventory management system for **Timsur Farms**. The system records **stock coming in**, **stock going out**, and **every sale**, and keeps a **detailed, accountable record** of who did what — which staff member entered stock, who sold which items, what is selling fastest, what is running low, and how the business is performing over time. Sales follow an **order → print for approval → release stock** flow so nothing leaves the store without a signed/approved receipt.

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

### 4.3 Orders, Approval & Sales
- **Raise an order** (one or more items, quantities, prices) and **print its receipt for approval** before any stock is released.
- **Release stock** on approval — this is the point the sale is finalised and **stock on hand decreases**. Stock cannot be over-released (the system blocks release if quantity isn't available).
- The receipt can be **printed or shared** (e.g. as PDF), shows a **pending/approved** status, and has signature lines for approval.
- Prices can be **edited/overridden per line at order time**, and the catalogue price can be **changed as prices change** (see 4.4).
- Records **who raised the order**, **who released it**, **what**, **how much**, and **when**.

### 4.4 Products & Prices
- Maintain a product list (name, category, selling price, cost price, low-stock threshold).
- **Edit prices easily as prices change** — a dedicated screen for updating selling/cost prices.
- Flag products that have dropped **below their low-stock threshold**.

### 4.5 Detailed Record-Keeping & Reports (Admin)
This is the heart of the system — full accountability and insight:
- **Daily sales report:** total sales and revenue for a chosen day, with the list of orders. _(Available on the shop laptop and remotely.)_
- **Daily stock-balance report:** current quantity on hand per product, with low-stock flags.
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

**Total: ₦100,000** (fixed price for the v1 scope above).

| Item | Amount (₦) |
|---|---:|
| Design & setup (data model, UI, project scaffolding) | 15,000 |
| Shop desktop app (orders, approval & receipts, stock-in/out, prices, offline) | 40,000 |
| Cloud sync + admin dashboard & daily reports | 30,000 |
| Testing, user guide, deployment & handover | 15,000 |
| **Total** | **100,000** |

- **Hosting:** ₦0/month on free tiers (no recurring cost for v1).
- Price covers the v1 scope defined in this brief. New features requested after approval are quoted separately (see section 11).

### Suggested payment schedule
- **50% (₦50,000)** on approval to begin.
- **50% (₦50,000)** on delivery and handover.

---

## 10. Assumptions

- **One shop/location** for v1. The system will be built so multiple locations can be added later (see section 11).
- Runs on **one Windows laptop** (confirmed by the client); that laptop is where staff raise orders and enter stock.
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

## 13. Client Feedback — Resolved (1 Oct 2026)

- [x] **Business name:** Timsur Farms (shown on receipts). _Logo can be added later — see section 11._
- [x] **Budget:** ₦100,000 (reflected in section 9).
- [x] **Order & approval:** raise an order and print the receipt for approval before stock is released. _Built into section 4.3._
- [x] **Reports:** daily sales report and daily stock-balance report. _Added to section 4.5._
- [x] **Editable prices:** a screen to edit prices as they change. _Added to section 4.4._
- [x] **Device:** one Windows laptop.
- [x] **Staff:** Nanna Lipdo (salesperson), Mr. Timchang Gambo (admin).

_Open for confirmation:_
- [ ] Payment methods — cash and bank transfer both recorded as labels; anything else?
- [ ] Any additional field the farm wants on the printed receipt (e.g. phone number, address)?

---

_Scope confirmed with the client on 1 Oct 2026. Build is under way; remaining open items are listed in section 13._
