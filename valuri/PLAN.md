# Valuri

## Faza 1 (acum): client static, pe GitHub Pages
Un val = un fir din Fediverse. Conectare OAuth (PKCE) la Mastodon sau compatibil; arbore de răspunsuri,
redare în timp, editare și versiuni, sondaje, actualizare la 15 s, demonstrație fără cont.

Limite: nu se vede textul în timp ce e scris; doar autorul își poate edita mesajul; fără cifrare cap la cap;
traducerile (în afară de RO/EN) sunt automate, neverificate de vorbitori nativi. Citirea fără cont depinde de ce permite serverul sursă.

## Faza 2: server propriu (ex. valuri.fediverse.ro, YunoHost sau VPS)
- Node.js 24+ pe Ubuntu 26, ActivityPub cu Fedify, conturi/grupuri proprii
- blip-uri editate simultan de mai mulți (CRDT, Yjs) și scriere vizibilă literă cu literă (WebSocket)
- pentru serverele care nu cunosc extensia, fiecare blip rămâne o postare obișnuită
- extensii (gadgeturi): listă de sarcini, hartă, calendar; roboți
- moderare, blocare de domenii, export, ștergere federată, obligații GDPR: de rezolvat înainte de lansare

Necesită: o gazdă cu server, o înregistrare DNS și cineva care să modereze.
