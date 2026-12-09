const UA = 'lorcana-optimizer-meta-probe';
for (const url of ['https://duels.ink/robots.txt', 'https://duels.ink/stats']) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const text = await res.text();
    console.log('==', url, res.status, res.headers.get('content-type'), text.length);
    if (url.endsWith('robots.txt')) { console.log(text.slice(0, 1500)); continue; }
    const scripts = [...text.matchAll(/<script[^>]*>/g)].map(m => m[0]).slice(0, 12);
    console.log('scripts', scripts);
    const next = text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    console.log('NEXT_DATA', !!next, next ? next[1].slice(0, 600) : '');
    const push = [...text.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)].map(m => m[1]);
    console.log('next_f chunks', push.length, 'total chars', push.join('').length);
    const joined = push.join('').replace(/\\"/g, '"');
    for (const kw of ['winrate', 'winRate', 'matchup', 'archetype']) {
      const i = joined.indexOf(kw); console.log(kw, i, i >= 0 ? joined.slice(Math.max(0, i - 200), i + 400) : '');
    }
    const apis = [...new Set([...text.matchAll(/["'](\/api\/[^"'?]+)/g)].map(m => m[1]))];
    console.log('api paths', apis);
  } catch (e) { console.log('ERR', url, e.message); }
}
