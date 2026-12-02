# Finances: the section's log

The current section (`CLAUDE.md`, *Section focus*), after Library (the owner's beautify handoff, Nov 29: "Pick up & complete the Finances audit"). Its scope freeze lifts while it is current. Screens, in the order they are audited: the sidebar's accounts, Dashboard, Transactions, Budgets, Recurring, Paychecks, Calendar, Net worth, Collection, Reports, each in light and dark.

## Vision

Finances answers one question first: **what's left after this paycheck's bills, and is anything about to go wrong?** Everything else (where the money went, net worth, the accounts) is one click under it, never in the way. It reads like a calm bank statement written by someone who knows the household: whole names (*Everyday Checking*, never *Chase …*), figures that agree wherever they appear, plain sentence-case words, and nothing that leaves the house. On a good day it says so in a glance; on a bad day (a bill that will overdraw checking, an account a month out of date) it says which, and the one thing to do.

*(Drafted Nov 29; the owner corrects it here.)*

## Findings

| # | Screen | Severity | What | Status |
|---|---|---|---|---|
| F1 | The sidebar's accounts | UX | Long names were cut to *Chase …*, *BofA S…*, *Credit ca…*, with the accounts 22px in under their group. Names and groups take two lines at most, whole; the accounts sit 11px in. | Done |
| F2 | Transactions | UX | The filters wrapped into a ragged second row (*Every month* and *In and out* alone and wide at 1024px). The search has the top row, with *Show all* at its end; the pickers share the next row in equal widths at every window width (two to a row on a phone). | Done |
| F3 | Net worth | Look | *Track From Then* and *Count Everything* in Title Case. Sentence case. | Done |
| F4 | Reports, an account's page, Investments, Collection | Look | The balance charts' axes said *$4.00k*, *$3.00k* where Calendar's and Net worth's say *$4k*. One axis style. | Done |
| F5 | Recurring | Look | *Where it goes* headed *−$5,264.76* over *Spent in a typical month*, a double negative beside the donut's *$5,265 a month*. The headline is *$5,264.76*. | Done |
| F6 | Paychecks | — | The account tiles' balances line up even where a name takes two lines (each name keeps two lines). | Looked at |
| F7 | Collection, empty | — | Two *Add a card* buttons (the top bar's and the card's own). The card's is the only one on a phone, so it stays. | No change |
| F8 | Dashboard, Budgets, Calendar (light and dark) | — | Nothing cut off and no contrast problem in the pictures; the preview's accessibility pass (axe, in CI's app smoke) checks every Finances screen in both themes. | Looked at |

## Where it stands (Nov 29)

**Audited:** every screen above, in light and dark. **Owed:** the owner's Mac check (`owner.md`), with Home's and Library's.

## Feature ideas

## Look suggestions

## Approved

## Rejected

## Done

- F1 to F5 (the beautify handoff's PR 2).
