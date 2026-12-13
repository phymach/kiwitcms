# Kiwi TCMS front-end

Angular application which renders the pages under `/plan/`, `/case/` and
`/cases/`. All other pages are still Django templates, see `tcms/templates/`.

    npm ci
    npm run build    # creates ../tcms/static/ng/
    npm run lint
    npm test

For development start Django on port 8000 and then run `npm start`, which
forwards API requests to Django. Log in at http://localhost:4200/accounts/login/
and open http://localhost:4200/plan/search/.

Translations come from `tcms/locale/`. Strings which aren't used anywhere else
in Kiwi TCMS must be listed in `tcms/ui_api/strings.py`.
