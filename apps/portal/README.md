# Public research catalogue

Build the static catalogue locally with Python 3.11+ from the repository root.
Supply a new output directory under an existing parent.

```sh
python3 -m apps.portal /tmp/oal-catalogue-v1
python3 -m apps.portal /tmp/oal-catalogue-p1 --results /path/to/reviewed-manifests
python3 -m unittest tests.test_discovery.PortalTests tests.test_portal_languages tests.test_interchange
```

Open `index.html` for the Korean portal or `index.en.html` for English. Both
introduce the public field guide before the questions. Each page links to
the same view in the other language, including field filters, candidate details,
the results index and contribution instructions. The original English field,
detail, results and contribution URLs remain available; their Korean siblings
end in `.ko.html`. Both languages link to the same versioned source JSON.
All navigation works offline. Following an external source link opens that site.

The home and contribution pages carry one English agent setup prompt (the same
text on both editions) with an optional copy button; `portal.js` also adds a
Light/Dark toggle. Without JavaScript both controls stay hidden and the pages
remain fully readable. The site ships its own `fonts/` (Pretendard and JetBrains
Mono, SIL OFL 1.1) and makes no external requests.

The builder reads the bundled, release-pinned public candidates, stylesheets,
`portal.js` and the Control Room's packaged offline fonts.
It refuses to replace any existing output directory. Private projects, reviewer
notes, credentials and run artifacts have no input path into the site. The
current results index is empty. See [the portal design](../../docs/COMMUNITY_PORTAL.md)
for planned moderated contributions and interchange.
