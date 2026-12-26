# The Doge browser is made to be inscribed once

An inscription can't be edited, so everything a visitor would miss has to be in the file from the start, and everything
that will change has to live outside it.

**Decided**

1. **The site gets the window.** One bar, and the proof behind a padlock. A warning takes space only when there is one.
2. **What changes comes from a name.** Places to visit and the id of a newer version are a small JSON page on a name.
   The file knows which address must hold that name and sign it, so a buyer of the name can't speak for the browser.
3. **No updates by themselves.** The browser says that a newer version exists. The visitor saves it, or doesn't.
4. **No wallet inside.** It shows an address, a QR code and a link that opens the visitor's own wallet. A page anyone can
   copy is a bad place to type wallet words.
5. **A site runs in a box.** No access to other tabs, to saved things of other sites, or to a server of its own.
   Its files and saves go through the browser, which checks the files.
6. **Memory given by a stranger is thrown away.** Inside a sandbox the window's name is the only memory. Whoever opens a
   window can fill that in, so it counts only after a reload.
7. **New indexes are suggested, never switched on.** They come with the same signed news. The visitor sees the address and
   adds it, or doesn't. A suggestion can only add someone to ask; it can't take one away.
8. **Locked in, it says so.** Viewers that forbid an inscription to ask anybody get a plain explanation and a way out.
9. **A sale is checked by somebody else.** After a sale every signature of the old holder is still right, so an old answer
   would look proved. Someone who is not the index is asked whether the coin moved. Unsure means it says unsure, and a
   coin that moved means no address to pay.
10. **The core needs nothing.** Names, proofs and paying work without any library. Extras, such as 3D and music, load
    libraries from the chain, and only when a file needs them. Kinds of files nobody thought of yet are for add-ons.
11. **It always starts.** Damaged memory is left out, and a page that was open when the browser died waits for a click.
12. **It promises only what it holds to.** A page can carry off what you type through a link you click, as on any website,
    so the file says that instead of claiming that nothing can leave.
13. **It knows subnames before they start.** `pay.jon.doge` counts from block 6,550,000 (spec §5.9), and this file is
    inscribed once. It checks one with the coin and the key of its parent, never pays the parent in its place, and
    refuses an address that the holder did not sign.

**Why, lens by lens** (ways of looking at it from each person's public record, not quotes or endorsements)

| Lens | Where it lands |
| --- | --- |
| Satoshi (most weight) | Nobody can change a copy you hold. Every file is checked by its hash on your own device. |
| Casey | One file, one inscription, and it can open any other. |
| Vitalik | You pick who is asked, and can ask several. |
| Elon | Send a friend a link, and they are browsing Dogecoin. |
| CZ (least weight) | Favorites and recent sites bring people back. This lens would like updates that install themselves. |

**Where they disagree:** updates. An update that installs itself is an admin switch, so Satoshi's lens wins.
