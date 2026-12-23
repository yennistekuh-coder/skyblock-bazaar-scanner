# Bazaar Scanner – Hypixel SkyBlock

Een webapp die laat zien wat er op de Hypixel SkyBlock bazaar nu **goedkoop** is vergeleken met normaal, zodat je kunt kopen als iets goedkoop is en verkopen als het weer duur is. Items die je gekocht hebt houdt hij bij, en je krijgt een melding zodra je doelprijs gehaald is.

Er hoeft niks geïnstalleerd te worden: alles draait in de browser.

## Openen

- **Online**: https://yennistekuh-coder.github.io/skyblock-bazaar-scanner/
- **Lokaal**: download de bestanden en open `index.html` in Chrome, Edge of Firefox. Zonder de map `data` haalt hij de historie dan zelf op, en dat duurt een paar minuten.

De site laadt meteen: de prijshistorie van alle items vanaf 10k (tot 500 items) wordt elk uur door GitHub Actions opgehaald en klaargezet. De prijs van nu komt elke minuut live van Hypixel.

## Wat zit erin?

| Tab | Wat het doet |
| --- | --- |
| Koopkansen | Elk item vergeleken met de normale prijs van de gekozen periode (1 week tot 1 jaar, standaard 2 maanden), met een advies: *Koop nu*, *Bijna goedkoop*, *Goedkoop, maar pas op*, *Normaal* of *Duur nu*. Klik op een item voor de grafiek en een stappenplan. |
| Mijn flips | Wat je gekocht hebt, met de winst van nu en een melding (met geluid) zodra de doelprijs gehaald is. |
| Margeflips | Klassiek flippen: buy order op de ene prijs, sell offer op de andere, gesorteerd op winst per uur. Items waar de buy order meer dan 20% onder direct kopen zit vallen weg, want die buy orders worden bijna nooit gevuld. |
| Nieuws & mayor | Patch notes van de laatste 45 dagen met de bazaar-items die erin genoemd worden, plus de mayor, minister en de stand van de verkiezing. |

## Hoe werkt het advies?

- **Normaal** = de mediaanprijs (insta-buy) in de gekozen periode.
- **Koop nu**: de prijs van nu ligt minstens de ingestelde korting (standaard 30%) onder normaal.
- **Bijna goedkoop**: minstens de helft van die korting.
- **Goedkoop, maar pas op**: goedkoop, maar de prijs staat al minstens 2 weken zo laag (dan is het geen dip maar een nieuwe prijs), de prijs is sinds een patch meer dan 15% gezakt, de prijs zakt hard (meer dan 25% per maand), hij zakt en er wordt ook veel minder gehandeld (dan is het misschien niet meer meta), of er wordt bijna niks gehandeld.
- **Duur nu**: minstens 15% boven normaal.
- *Kwam X× eerder zo laag*: hoe vaak de prijs in de periode al eens zo diep onder normaal zakte en daarna weer terugkwam.
- *Per stuk*: winst na 1,25% bazaar tax als de prijs terug naar normaal gaat, gerekend met direct kopen.
- **Groot verschil tussen direct kopen en de hoogste buy order** (meer dan 10%): dan krijg je een waarschuwing, want een buy order wordt daar bijna nooit gevuld en direct verkopen levert veel minder op. Boven 20% wordt het *Goedkoop, maar pas op*.

Sorteren kan op beste advies, meeste of minste winst per stuk, meeste % goedkoper en meest gehandeld. Met *Min. winst per stuk* en *Max. prijs* filter je op wat een item minimaal moet opleveren en wat je maximaal wilt betalen.

In de grafiek van een item zie je met je muis (of door te tikken) per punt de datum en de prijs van kopen en direct verkopen. Beide lijnen kun je los aan en uit zetten.

Labels: **In patch notes** (genoemd in een patch note van de laatste 45 dagen; is de prijs sinds die patch meer dan 15% gestegen of gezakt, dan staat dat erbij, en in het item zie je wat er in de patch notes over staat) en **Mayor / Minister / Straks** (het item hoort bij het gebied van de huidige mayor, de minister of de mayor die nu de verkiezing wint).

## Meldingen

Klik in *Mijn flips* op **Meldingen aanzetten**. Je krijgt een melding zolang de pagina open staat; een tabblad op de achtergrond is genoeg. De doelprijs is standaard de normale prijs (of +30% als die lager is dan wat je betaalde) en kun je aanpassen. Je flips worden in je eigen browser opgeslagen.

## Waar komt de data vandaan?

| Wat | Bron |
| --- | --- |
| Live bazaar (prijzen, orders, volume) | [Hypixel API](https://api.hypixel.net) `/v2/skyblock/bazaar`, elke minuut |
| Itemnamen en NPC-prijzen | Hypixel API `/v2/resources/skyblock/items` |
| Mayor, minister en verkiezing | Hypixel API `/v2/resources/skyblock/election` |
| Prijshistorie | [Coflnet API](https://sky.coflnet.com/wiki/api), dezelfde data waar bazaartracker.com op draait |
| Patch notes | [Hypixel SkyBlock Wiki](https://hypixelskyblock.minecraft.wiki), die de forum-posts overneemt |

Voor geen van deze bronnen is een API key nodig.

## Let op

- De scanner weet niet **waarom** iets goedkoop is. Kijk daarom ook naar *Pas op*, de patch notes en de mayor, en doe bij twijfel zelf research.
- Flip alles met de hand: macro's of automatisch flippen is tegen de regels van Hypixel.

## Hoe de data wordt bijgewerkt

`.github/workflows/pages.yml` draait elk uur (en bij elke push). Het start `scripts/update-data.mjs`, dat de bazaar ophaalt, alle items vanaf 10k met minstens 5M handel per week kiest, van elk item de historie van een week en een jaar bij Coflnet ophaalt en die als `data/short.json` en `data/long.json` op GitHub Pages zet. Je kunt het ook met de hand starten via *Actions → Data bijwerken en publiceren → Run workflow*.

## Bestanden

- `index.html`: de pagina
- `style.css`: de opmaak
- `app.js`: API's ophalen, analyse, advies, meldingen en de weergave
- `scripts/update-data.mjs`: haalt elk uur de prijshistorie op
- `.github/workflows/pages.yml`: draait dat script en publiceert de site
