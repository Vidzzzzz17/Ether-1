// Only explicit, public lookups. Each entry maps to its own in-process MCP server.
type Value = Record<string, unknown> | undefined;
const obj = (x: unknown): Value =>
  x !== null && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : undefined;
const arr = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const text = (x: unknown) =>
  typeof x === "string" ? x.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, 160) :
  typeof x === "number" && Number.isFinite(x) ? String(x) : "";
const line = (...parts: unknown[]) => text(parts[0]) ? parts.map(text).filter(Boolean).join(" · ") : "";
const lines = (value: unknown, pick: (row: NonNullable<Value>) => string) =>
  (Array.isArray(value) ? value : (() => { throw new Error("Unexpected source format"); })())
    .slice(0, 3).flatMap((row: unknown) => {
      const record = obj(row);
      const result = record && pick(record);
      return result ? [result] : [];
    });
const one = (...pieces: unknown[]) => {
  const result = line(...pieces);
  if (!result) throw new Error("Unexpected source format");
  return [result];
};
const first = (x: unknown) => arr(x)[0];
const latest = (x: unknown) => arr(x).at(-1);
const enc = encodeURIComponent;
const url = (base: string, params: Record<string, string>) => base + "?" + new URLSearchParams(params);
const name = /^[a-z0-9][a-z0-9._-]{0,59}$/i;
const words = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'’&()-]{0,69}$/u;
const numeric = /^[1-9][0-9]{0,9}$/;

type Group = "Packages" | "Coding and models" | "Research and reference" | "Public data";
type Connector = {
  id: string;
  label: string;
  group: Group;
  description: string;
  sample: string;
  pattern: RegExp;
  endpoint: (query: string) => string;
  project: (value: unknown, query: string) => string[];
};
export const publicConnectors: readonly Connector[] = [
  { id: "npm", label: "npm", group: "Packages", description: "JavaScript package release", sample: "zod",
    pattern: /^(?:@[a-z0-9][a-z0-9._-]{0,29}\/)?[a-z0-9][a-z0-9._-]{0,49}$/i,
    endpoint: q => "https://registry.npmjs.org/" + enc(q) + "/latest",
    project: d => { const x = obj(d); return one(x?.name, x?.version, x?.license, x?.description); } },
  { id: "pypi", label: "PyPI", group: "Packages", description: "Python package release", sample: "requests", pattern: name,
    endpoint: q => "https://pypi.org/pypi/" + enc(q) + "/json",
    project: d => { const x = obj(obj(d)?.info); return one(x?.name, x?.version, x?.requires_python, x?.summary); } },
  { id: "crates", label: "crates.io", group: "Packages", description: "Rust crate and stable version search", sample: "serde", pattern: name,
    endpoint: q => url("https://crates.io/api/v1/crates", { page: "1", per_page: "3", q }),
    project: d => lines(obj(d)?.crates, x => line(x.name, x.max_stable_version, x.description)) },
  { id: "go", label: "Go Module Proxy", group: "Packages", description: "Latest public Go module release", sample: "golang.org/x/text",
    pattern: /^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}(?:\/[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*){1,6}$/i,
    endpoint: q => "https://proxy.golang.org/" + q.split("/").map(p => enc(p.replace(/[A-Z]/g, c => "!" + c.toLowerCase()))).join("/") + "/@latest",
    project: (d, q) => { const x = obj(d); return one(x?.Version, q, x?.Time); } },
  { id: "rubygems", label: "RubyGems", group: "Packages", description: "Ruby gem release", sample: "jekyll", pattern: name,
    endpoint: q => "https://rubygems.org/api/v1/gems/" + enc(q) + ".json",
    project: d => { const x = obj(d); return one(x?.name, x?.version, first(x?.licenses), x?.info); } },
  { id: "packagist", label: "Packagist", group: "Packages", description: "PHP Composer package search", sample: "monolog",
    pattern: /^[a-z0-9][a-z0-9._-]{0,30}(?:\/[a-z0-9][a-z0-9._-]{0,30})?$/i,
    endpoint: q => url("https://packagist.org/search.json", { q, per_page: "3" }),
    project: d => lines(obj(d)?.results, x => line(x.name, x.description)) },
  { id: "nuget", label: "NuGet", group: "Packages", description: ".NET package version index", sample: "dapper", pattern: name,
    endpoint: q => "https://api.nuget.org/v3-flatcontainer/" + enc(q.toLowerCase()) + "/index.json",
    project: (d, q) => {
      const versions = obj(d)?.versions;
      if (!Array.isArray(versions)) throw new Error("Unexpected source format");
      const stable = latest(versions.filter(v => typeof v === "string" && !v.includes("-")));
      return stable ? one(stable, q, "last stable version in index") : [];
    } },
  { id: "maven", label: "Maven Central", group: "Packages", description: "Java artifact by group:artifact", sample: "junit:junit",
    pattern: /^[a-z0-9][a-z0-9._-]{0,45}:[a-z0-9][a-z0-9._-]{0,31}$/i,
    endpoint: q => {
      const [group, artifact] = q.split(":");
      return url("https://search.maven.org/solrsearch/select", { q: "g:" + group + " AND a:" + artifact, rows: "1", wt: "json" });
    },
    project: d => lines(obj(obj(d)?.response)?.docs, x => line(x.id, x.latestVersion, x.p)) },
  { id: "hex", label: "Hex", group: "Packages", description: "Elixir/Erlang package release", sample: "phoenix", pattern: name,
    endpoint: q => "https://hex.pm/api/packages/" + enc(q),
    project: d => { const x = obj(d); return one(x?.name, x?.latest_stable_version, obj(x?.meta)?.description); } },
  { id: "brew", label: "Homebrew", group: "Packages", description: "Homebrew core formula", sample: "git", pattern: /^[a-z0-9][a-z0-9._+@-]{0,59}$/i,
    endpoint: q => "https://formulae.brew.sh/api/formula/" + enc(q) + ".json",
    project: d => { const x = obj(d); return one(x?.name, obj(x?.versions)?.stable, x?.desc); } },
  { id: "cocoapods", label: "CocoaPods", group: "Packages", description: "Recent published Apple-platform pod versions", sample: "Alamofire", pattern: name,
    endpoint: q => "https://trunk.cocoapods.org/api/v1/pods/" + enc(q),
    project: d => {
      const versions = obj(d)?.versions;
      if (!Array.isArray(versions)) throw new Error("Unexpected source format");
      return lines(versions.slice().sort((a, b) => text(obj(b)?.created_at).localeCompare(text(obj(a)?.created_at))), x => line(x.name, x.created_at));
    } },
  { id: "hf", label: "Hugging Face", group: "Coding and models", description: "Public AI model search", sample: "Qwen3.5-2B", pattern: words,
    endpoint: q => url("https://huggingface.co/api/models", { search: q, limit: "3" }),
    project: d => lines(d, x => x.private === true ? "" : line(x.id, x.pipeline_tag, x.downloads, "downloads")) },
  { id: "gitlab", label: "GitLab", group: "Coding and models", description: "Public project search", sample: "gitlab", pattern: words,
    endpoint: q => url("https://gitlab.com/api/v4/projects", { search: q, visibility: "public", per_page: "3" }),
    project: d => lines(d, x => line(x.path_with_namespace, x.description, x.star_count, "stars")) },
  { id: "stack", label: "Stack Overflow", group: "Coding and models", description: "Public question by numeric ID", sample: "11227809", pattern: numeric,
    endpoint: q => "https://api.stackexchange.com/2.3/questions/" + q + "?site=stackoverflow&pagesize=1",
    project: d => lines(obj(d)?.items, x => line(x.title, x.answer_count, "answers")) },
  { id: "hn", label: "Hacker News", group: "Coding and models", description: "Public story by numeric ID", sample: "8863", pattern: numeric,
    endpoint: q => "https://hacker-news.firebaseio.com/v0/item/" + q + ".json",
    project: d => { const x = obj(d); return x?.type === "story" && !x.dead && !x.deleted ? [line(x.title, x.score, "points")].filter(Boolean) : []; } },
  { id: "wiki", label: "Wikipedia", group: "Research and reference", description: "English article title search", sample: "TypeScript", pattern: words,
    endpoint: q => url("https://en.wikipedia.org/w/rest.php/v1/search/title", { q, limit: "3" }),
    project: d => lines(obj(d)?.pages, x => line(x.title, x.description)) },
  { id: "wikidata", label: "Wikidata", group: "Research and reference", description: "Public entity search", sample: "TypeScript", pattern: words,
    endpoint: q => url("https://www.wikidata.org/w/api.php", { action: "wbsearchentities", search: q, language: "en", format: "json", limit: "3" }),
    project: d => lines(obj(d)?.search, x => line(x.label, x.id, x.description)) },
  { id: "books", label: "Open Library", group: "Research and reference", description: "Book title and author search", sample: "The Hobbit", pattern: words,
    endpoint: q => url("https://openlibrary.org/search.json", { q, fields: "title,author_name,first_publish_year,key", limit: "3" }),
    project: d => lines(obj(d)?.docs, x => line(x.title, first(x.author_name), x.first_publish_year)) },
  { id: "crossref", label: "Crossref", group: "Research and reference", description: "Research paper title and DOI search", sample: "attention is all you need", pattern: words,
    endpoint: q => url("https://api.crossref.org/works", { query: q, rows: "3", select: "title,DOI" }),
    project: d => lines(obj(obj(d)?.message)?.items, x => line(first(x.title), x.DOI)) },
  { id: "ror", label: "Research Organization Registry", group: "Research and reference", description: "University and research institution search", sample: "IIT Bombay", pattern: words,
    endpoint: q => url("https://api.ror.org/v2/organizations", { query: q }),
    project: d => lines(obj(d)?.items, x => {
      const names = arr(x.names);
      const display = names.map(obj).find(n => arr(n?.types).includes("ror_display"));
      return line(display?.value, x.id, obj(obj(first(x.locations))?.geonames_details)?.country_name);
    }) },
  { id: "worldbank", label: "World Bank", group: "Public data", description: "Country profile by three-letter code", sample: "IND", pattern: /^[a-z]{3}$/i,
    endpoint: q => url("https://api.worldbank.org/v2/country/" + q.toUpperCase(), { format: "json" }),
    project: d => lines(arr(d)[1], x => line(x.name, x.capitalCity, obj(x.region)?.value, obj(x.incomeLevel)?.value)) },
  { id: "quakes", label: "USGS Earthquakes", group: "Public data", description: "Three recent recorded earthquakes above a magnitude", sample: "4", pattern: /^(?:[1-8](?:\.[0-9])?|9(?:\.0)?)$/,
    endpoint: q => url("https://earthquake.usgs.gov/fdsnws/event/1/query", { format: "geojson", orderby: "time", limit: "3", minmagnitude: q }),
    project: d => lines(obj(d)?.features, x => {
      const p = obj(x.properties);
      const t = p?.time;
      const date = typeof t === "number" && Number.isFinite(t) && Math.abs(t) < 8.64e15 ? new Date(t).toISOString() : "";
      return line(p?.place, typeof p?.mag === "number" ? "M" + p.mag : "", date);
    }) },
  { id: "mdn", label: "MDN Web Docs", group: "Coding and models", description: "Web API and CSS reference search", sample: "fetch", pattern: words,
    endpoint: q => url("https://developer.mozilla.org/api/v1/search", { q, locale: "en-US" }),
    project: d => lines(obj(d)?.documents, x => {
      const path = typeof x.mdn_url === "string" && /^\/en-US\/docs\/[a-zA-Z0-9/_%-]+$/.test(x.mdn_url) ? x.mdn_url : "";
      return line(x.title, x.summary) + (path ? " · https://developer.mozilla.org" + path : "");
    }) },
  { id: "lifecycle", label: "endoflife.date", group: "Coding and models", description: "Runtime release and end-of-support dates", sample: "nodejs", pattern: /^[a-z][a-z0-9-]{0,49}$/,
    endpoint: q => "https://endoflife.date/api/v1/products/" + q + "/",
    project: d => lines(obj(obj(d)?.result)?.releases, x => line(x.label, obj(x.latest)?.name,
      x.isEol === true ? "end of life" : x.isMaintained === true ? "maintained" : "",
      typeof x.eolFrom === "string" ? "support ends " + x.eolFrom : "")) },
  { id: "deps", label: "deps.dev", group: "Packages", description: "npm package default version and publication date", sample: "zod",
    pattern: /^(?:@[a-z0-9][a-z0-9._-]{0,25}\/)?[a-z0-9][a-z0-9._-]{0,49}$/i,
    endpoint: q => "https://api.deps.dev/v3/systems/npm/packages/" + enc(q),
    project: d => {
      const x = obj(d);
      if (!Array.isArray(x?.versions)) throw new Error("Unexpected source format");
      const row = x.versions.map(obj).find(v => v?.isDefault === true);
      const key = obj(row?.versionKey);
      return row ? one(key?.name, key?.version, row.publishedAt, row.isDeprecated === true ? "deprecated" : "") : [];
    } },
  { id: "docker", label: "Docker Hub", group: "Packages", description: "Public container image tag and supported architectures", sample: "node:alpine",
    pattern: /^[a-z0-9][a-z0-9_-]{0,25}(?:\/[a-z0-9][a-z0-9_-]{0,25})?:[a-zA-Z0-9][a-zA-Z0-9_.-]{0,23}$/,
    endpoint: q => { const [image, tag] = q.split(":"); const [owner, repo] = image.includes("/") ? image.split("/") : ["library", image];
      return "https://hub.docker.com/v2/namespaces/" + owner + "/repositories/" + repo + "/tags/" + tag; },
    project: (d, q) => {
      const x = obj(d);
      return one(x?.name, q, x?.last_updated,
        [...new Set(arr(x?.images).map(obj).map(i => text(i?.architecture)).filter(arch => arch && arch !== "unknown"))].slice(0, 8).join(", "));
    } },
  { id: "datacite", label: "DataCite", group: "Research and reference", description: "Research datasets and resources by title", sample: "machine learning", pattern: words,
    endpoint: q => url("https://api.datacite.org/dois", { query: q, "page[size]": "3" }),
    project: d => lines(obj(d)?.data, x => { const a = obj(x.attributes);
      return line(obj(first(a?.titles))?.title, a?.doi, a?.publicationYear, obj(a?.types)?.resourceTypeGeneral); }) },
  { id: "learn", label: "Microsoft Learn", group: "Coding and models", description: "Public developer documentation search", sample: "LINQ", pattern: words,
    endpoint: q => url("https://learn.microsoft.com/api/search", { search: q, locale: "en-us", "$top": "3" }),
    project: d => lines(obj(d)?.results, x => line(x.title, x.description,
      typeof x.url === "string" && /^https:\/\/learn\.microsoft\.com\/en-us\/[a-zA-Z0-9/%_-]+$/.test(x.url) ? x.url : "")) },
  { id: "baseline", label: "Web Platform Status", group: "Coding and models", description: "Browser compatibility by web feature ID", sample: "grid", pattern: /^[a-z][a-z0-9-]{0,59}$/,
    endpoint: q => "https://api.webstatus.dev/v1/features/" + q,
    project: d => {
      const x = obj(d), status = obj(x?.baseline);
      const implementations = obj(x?.browser_implementations);
      const versions = ["chrome", "edge", "firefox", "safari"].flatMap(browser => {
        const support = obj(implementations?.[browser]);
        return support?.status === "available" && text(support.version) ? [browser + " " + text(support.version)] : [];
      }).join(", ");
      const baseline = status?.status === "widely" ? "widely available" : status?.status === "newly" ? "newly available" :
        status?.status === "limited" ? "limited availability" : "no Baseline status";
      return one(x?.name, baseline, status?.high_date, versions);
    } },
  { id: "debian", label: "Debian Sources", group: "Packages", description: "Debian source package versions and suites", sample: "git", pattern: /^[a-z0-9][a-z0-9+.-]{0,59}$/,
    endpoint: q => "https://sources.debian.org/api/src/" + enc(q) + "/",
    project: d => {
      const x = obj(d);
      if (x?.error === 404) return [];
      return lines(x?.versions, v => line(x?.package, v.version, arr(v.suites).map(text).filter(Boolean).slice(0, 4).join(", ")));
    } },
  { id: "pubdev", label: "pub.dev", group: "Packages", description: "Public Dart or Flutter package release", sample: "http", pattern: /^[a-z][a-z0-9_]{0,59}$/,
    endpoint: q => "https://pub.dev/api/packages/" + q,
    project: d => {
      const x = obj(d), release = obj(x?.latest), spec = obj(release?.pubspec);
      return one(x?.name, release?.version, spec?.description, obj(spec?.environment)?.sdk);
    } },
  { id: "jsr", label: "JSR", group: "Packages", description: "JavaScript Registry package and runtime support", sample: "@std/path",
    pattern: /^@[a-z0-9][a-z0-9-]{0,25}\/[a-z0-9][a-z0-9-]{0,35}$/,
    endpoint: q => { const [scope, pkg] = q.slice(1).split("/"); return "https://jsr.io/api/scopes/" + scope + "/packages/" + pkg; },
    project: d => {
      const x = obj(d), scope = text(x?.scope), packageName = text(x?.name);
      if (!scope || !packageName) throw new Error("Unexpected source format");
      const support = obj(x?.runtimeCompat);
      const runtimes = ["browser", "node", "deno", "bun", "workerd"].filter(runtime => support?.[runtime] === true).join(", ");
      return one("@" + scope + "/" + packageName, x?.latestVersion, x?.description, runtimes);
    } },
  { id: "dictionary", label: "Wiktionary", group: "Research and reference", description: "English dictionary definitions", sample: "serendipity",
    pattern: /^[a-z][a-z'-]{0,49}$/i,
    endpoint: q => "https://en.wiktionary.org/api/rest_v1/page/definition/" + enc(q.toLowerCase()),
    project: (d, q) => {
      const en = obj(d)?.en;
      if (en === undefined) return [];
      return lines(en, entry => {
        const definition = obj(first(entry.definitions))?.definition;
        const plain = typeof definition === "string" ? definition.replace(/<[^>]*>/g, "") : "";
        return plain ? line(q, entry.partOfSpeech, plain) : "";
      });
    } },
  { id: "openverse", label: "Openverse", group: "Research and reference", description: "Search openly licensed images by topic", sample: "moon", pattern: words,
    endpoint: q => url("https://api.openverse.org/v1/images/", { q, page_size: "3" }),
    project: d => lines(obj(d)?.results, x => {
      if (typeof x.id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x.id)) return "";
      const lic = typeof x.license === "string" ? x.license.toUpperCase() : "";
      const description = line(x.title, x.creator, lic, x.license_version);
      return description ? description + " · https://openverse.org/image/" + x.id : "";
    }) },
  { id: "registry", label: "Official MCP Registry", group: "Coding and models", description: "Discover server listings without installing anything", sample: "astro", pattern: /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,47}$/,
    endpoint: q => url("https://registry.modelcontextprotocol.io/v0.1/servers", { search: q, limit: "3", version: "latest" }),
    project: d => lines(obj(d)?.servers, x => { const s = obj(x.server); const transports = arr(s?.remotes).map(r => text(obj(r)?.type)).filter(Boolean);
      return line(s?.name, s?.version, [...new Set(transports)].join(", "), s?.description); }) },
];
