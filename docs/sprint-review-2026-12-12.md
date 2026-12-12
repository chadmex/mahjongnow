# MahjongNOW release review, 12 December 2026

## Baseline

On the live site at 375 x 667, the navigation hid Rules and Settings and the join button began at y=831. A new guest could play solo and select a tile. In a private lobby, removing the host left nobody authorized to start. Untimed hands could wait forever for a disconnected player.

## Sprint 1

Shipped seat recovery, host succession, profile-backed room snapshots, rematch checks, mobile navigation, the Resume card, three table finishes and motion-aware scenes. The test run passed 64 tests. A separate simulation completed 70 bot hands across seven rulesets.

| Review | Severity | Reproduction | Expected and verified correction |
| --- | --- | --- | --- |
| Purist | P1 | Restore a game, connect as a spectator and take over a bot without reopening the socket | Restart automation as soon as the seat is occupied |
| Casual | P1 | Leave a solo game for longer than the shot clock | Preserve the hand until the player returns. Carried to sprint 2 |
| Mobile | P2 | Enter the WebGL table and inspect console warnings | Use the supported PCF shadow mode |

Decision **CONTINUE TO SPRINT 2**

## Sprint 2

Shipped solo pause, snapshot-based reconnect status, simultaneous claim handling, host controls and keyboard access. All 69 tests passed.

| Review | Severity | Reproduction | Expected and verified correction |
| --- | --- | --- | --- |
| Purist | P1 | HK seed claim-6, discard 82, South passes and West pongs from the same view | Accept both eligible responses while rejecting stale windows |
| Purist | P1 | Change ORAMA tier during a timed turn | The timer must still fire after the hand version changes |
| Casual | P1 | Send a mixed settings change as a spectator | Reject unauthorized rule changes before changing bot pace |
| Casual | P2 | Open Settings, press Shift+Tab, Tab and Escape | Cycle between Close and Done and return to the opener |
| Mobile | P2 | Open Auto after losing host control | Show shot clock controls only to the current host |

The live rollout exposed an expired room request when the host replaced the server. The same saved code produced a 404 on each home visit.

Decision **CONTINUE TO SPRINT 3**

## Sprint 3

| Review | Severity | Reproduction | Expected correction |
| --- | --- | --- | --- |
| Casual | P2 | Open home after the saved room expires | Return an empty seat summary with HTTP 200 and clear the obsolete code |
| Mobile | P2 | Keep home in the background until expiry, then tap Resume | Refresh on foreground and verify again before entering |
| Purist | Pass | Check lobby, in-play, missing and unrelated seats | Only the seated session receives a room code and optional hand number |

The storage path must survive server replacement for games and profiles to survive redeployment. The current Render configuration does not provision a disk. The browser tests use emulated viewport sizes. They do not measure physical phone GPU performance.

All 70 tests and the production build passed. The three reviewers cleared the final changes.

- Casual player — STATUS: PASS — NO FURTHER FEEDBACK
- Mahjong purist — STATUS: PASS — NO FURTHER FEEDBACK
- Mobile player — STATUS: PASS — NO FURTHER FEEDBACK

Decision **TERMINATE — SHIP READY** for the tested release scope.
