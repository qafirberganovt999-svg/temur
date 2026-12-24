CLOUDFLARE PAGES'GA JOYLASH
1. platform.openai.com da API kalit oling va hisobga mablag' qo'ying.
2. dash.cloudflare.com > Workers & Pages > Create > Pages > Upload assets.
   Shu papkadagi fayllarni (yoki ZIP'ni) yuklang.
3. Loyiha > Settings > Variables and Secrets, ikkita Secret qo'shing:
   OPENAI_API_KEY  - OpenAI kalitingiz
   ACCESS_CODE     - o'zingiz o'ylagan kirish kodi (uzunroq bo'lsin)
4. Deployments > Create new deployment orqali fayllarni qayta yuklang.

GitHub orqali: fayllarni repo ildiziga qo'ying, Pages'da "Connect to Git"
tanlang, build command bo'sh, output directory: /

Kalitni hech qachon index.html yoki app.js ichiga yozmang.
