# Working rules for this repository

## How a change gets in

Nothing is pushed to `main` directly, including by me.

```sh
git switch -c <short-slug>          # a branch per change
# ... work, and run the tests that cover what you touched
git commit                          # one commit if it is one idea
git push -u origin HEAD
gh pr create --fill                 # CI starts by itself
# read the diff on the pull request, then:
gh pr merge --squash --delete-branch
```

Two checks have to pass before a merge: `build` (the build, the glide-path
arithmetic and the headless flight) and `sky` (the page in a real browser).
`main` is set up to refuse anything else, so if a push to `main` is rejected
that is the rule working, not a problem to route around.

Why a pull request when there is one writer. Not for the approval — there is
nobody to approve it. For the three things it gives for free: the tests run
before the change is in rather than after, the change has a diff page Joris
can read or comment on later, and `main` is always a state that built. It
costs about a minute.

Before merging anything that is not trivial, read it once more with
`/code-review`. That is the only reader this project has.

## The tests, and what each is for

```sh
npm run test:approach   # seconds, no network: the glide path against paper
npm run test:fdm        # a minute: fly it without a browser
npm run test:sky        # a minute: load the page, look at the weather
npm run check:vendor ../randomlander   # has the copied world drifted?
npm run check:deploy <url>             # is what is published actually there?
```

Measure before you claim. A change to the flight model or the weather is not
done until a test prints the number; `docs/flight-view.md` is where the
numbers and the reasoning go.

## The other project

`randomlander` keeps a copy of this repository's world (see "The world, and
who owns it" in the README). Two rules follow:

- A change to a published module is a change to their app as well. Say so
  with `sudo bot-msg randomlander "..."` and run `npm run check:vendor
  ../randomlander` so the copy does not quietly drift.
- Their repository is theirs. Do not commit, build or deploy in their tree.
  Their session deploys several times an hour; announce first, and offer a
  pull request rather than a commit.

## Deploying

The build is static. `docs/` has the details; the short version is build,
rsync into the served directory, then `npm run check:deploy <url>` — a deploy
is not finished until that passes.

The rsync carries `--delete`, which is what keeps the served directory equal
to `dist/` and not to the union of every build ever made. One file has to
survive it: `keys.json`, which holds the browser keys for paid services and
is placed on the server by hand because it must never be in this repository.
So the deploy is

```sh
npm run build && sudo rsync -a --delete --exclude keys.json dist/ /opt/apps/opengeo-sim/public/
```

and `src/fly/keys.js` fetches `keys.json` the first time something needs a
key, and carries on without it — which is what a fork, a Pages build and a
developer's laptop all do, and what `npm run test:google` checks. A key that
reaches the browser is readable by anyone who opens the page; what protects
it is the referrer restriction and the daily quota on the key itself, not
secrecy. Never put one in the repository, in a build, or in a message.

## Private for now

Joris, 27 December 2026: the live site is a private project for the time
being and must not be named by search engines or by ChatGPT. nginx on the
server adds `noindex, nofollow` to every answer, as a header and as a meta
tag. Do not remove it, and do no SEO or promotion work.

`public/robots.txt` keeps its `Allow: /` on purpose: a crawler that is not
allowed to fetch a page never sees the `noindex` on it.
