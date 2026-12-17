# Hay Day Shop: CircleCI web preview (candidate)

The config is isolated on branch circleci-manual so the existing main branch, GitHub Pages deployment and publishing workflows stay unchanged. Set up the CircleCI pipeline to read .circleci/config.yml from circleci-manual. Trigger with branch circleci-manual and build_web=true. The script fetches and packages the current main source in a temporary directory; it does not push or deploy. Default false runs no build job. Artifacts / web contains the preview archive and main commit SHA. 

Static preview uses a small Docker executor and no unnecessary cache. No signing secrets, no live deployment, no credentials required beyond repository checkout access. Not yet tested on CircleCI.
