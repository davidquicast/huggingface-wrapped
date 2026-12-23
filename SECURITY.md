# Security

Please report vulnerabilities privately through the repository's **Security > Report a vulnerability** form, not in a public issue. Include the steps to reproduce and what an attacker could gain.

What the app promises, and what a report should break:

- In the app, a person can only open their own personal Wrapped. Organization Wrappeds use public data only.
- Only public Hub information is read. The app has no access to anyone's private repositories, and never asks for it.
- Tokens never reach the browser, the logs or the dataset.
- The share cards and the summary behind them are kept in the app's own dataset, which is public. Only the server can write to it.
