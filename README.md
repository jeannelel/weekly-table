# The Weekly Table

A weekly meal planner: paste a recipe link from any site, pick a day, and keep every recipe in your own recipe box, with a saved copy of the ingredients and method so the recipe survives even if the website removes it. Rate each dish with your kids (loves it, it's OK, not a fan), drag meals between days, and get a shopping list for the week.

- `server.js`: the whole backend (Node 24, built-in SQLite, no dependencies).
- `public/index.html`: the web app.
- `.ankra/pipeline.yaml`: the Ankra CI pipeline that tests, builds, scans and publishes the image.
- `deploy/ankra-stack.yaml`: the Ankra stack that runs it on a cluster.

Every push to `main` runs Ankra CI, which publishes `registry.ankra.cloud/org-2f190f67-bba6-4ff0-acd6-219ba783d9f8/weekly-table:sha-<first 7 of the commit>`. The cluster pulls it with the `weekly-table-registry-pull` login from Ankra's vault. To roll a new build onto the cluster, put its tag in `deploy/ankra-stack.yaml` and run:

```bash
ankra cluster apply -f deploy/ankra-stack.yaml --cluster playground-0f7706 --wait
```
