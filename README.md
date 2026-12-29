# India Translator

Pakathula pesuradha kettutu **Tamil meaning**-um, **fast reply**-um sollura web app.
Hindi, Kannada, Telugu, Malayalam, English → Tamil (Tanglish-layum).

- Live-only screen: ippo pesuradhu mattum, munnadi pesunadhu illa
- Continuous ambient listening: pakathula yaaru pesinaalum kekkum
- 3 ready replies: first Tamil/Tanglish-la meaning, apram andha language-la reply + voice
- Fast reply chips: tap panna udane andha language-la pesum

## Live link (GitHub Pages)

Repo: https://github.com/justijusti546-ai/india-translator
App: https://justijusti546-ai.github.io/india-translator/

Pages enable panna (one time): repo → **Settings → Pages → Build and deployment →
Source: Deploy from a branch → Branch: `main`, folder: `/ (root)` → Save**.
Konja nerathula link live aagum.

## AI server (Vercel) — smart replies-kaga

GitHub Pages static mattum dhaan. Tamil meaning + smart reply AI-kaga
`api/translate.js` serverless function Vercel-la run aaganum:

1. https://vercel.com → Add New Project → indha GitHub repo-va import pannunga
2. Project → Settings → Environment Variables-la add pannunga (rendula onnu):
   - `OPENAI_API_KEY` — full result (Tamil + Tanglish + 3 smart replies), illa
   - `SARVAM_API_KEY` — Tamil meaning mattum + template replies
3. Deploy pannitu, Vercel URL-a `app.js`-la `API_BASE`-la podunga, commit pannunga

**API key-a code-layum repo-layum poda koodadhu.** Key Vercel env-la mattum.

Key illama kooda app work aagum: free MyMemory endpoint-la Tamil meaning varum,
replies template-aa varum. Smart replies venumna dhaan Vercel + key venum.

## Local test

```sh
python3 -m http.server 8000
# browser-la http://localhost:8000 open pannunga (mic-ku Chrome/Safari, HTTPS illa localhost venum)
```

## Apram (sell panra plan)

- Custom domain vaangi GitHub Pages / Vercel-la connect pannalam
- Free minutes limit + subscription (₹149/month maari) add pannalam
- App nalla sell aana, sondha earbuds device bundle pannalam
