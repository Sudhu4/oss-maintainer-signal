# OSS Maintainer Signal

OSS Maintainer Signal helps developers understand the maintenance health of open-source GitHub repositories. It turns repository activity into clear, measurable signals that highlight potential workload pressure, contributor dependency, and maintenance bottlenecks.

The project is free, open source, and built with TypeScript, Node.js, and React.

## Features

- Interactive repository analysis dashboard
- Eight deterministic maintenance signals
- Contributor concentration and bus factor analysis
- Unanswered backlog and stale pull request detection
- Resolution latency and contributor turnover tracking
- GitHub REST and GraphQL integration
- JSON report import and export
- Automatic detection of incomplete data
- CLI and batch analysis support

## Installation

Requirements include Node.js 22.13 or newer and npm.

```powershell
npm install
npm run build
```

## GitHub API Setup

Create a read-only [GitHub Personal Access Token](https://github.com/settings/personal-access-tokens).

Enter your token securely in PowerShell.

```powershell
$env:GITHUB_TOKEN = [System.Net.NetworkCredential]::new('', (Read-Host "GitHub Token" -AsSecureString)).Password
npm run web:dev
```

Open the local URL displayed in your terminal.

## Analyze a Repository

Click **Analyze repo** and enter a repository name, such as `pallets/flask`.

You can also use the CLI.

```powershell
node packages/cli/dist/index.js analyze pallets/flask
```

## Verification

```powershell
npm run verify
npm run verify:audit
```

## Privacy

GitHub tokens remain in your local environment. Repository scores provide maintenance indicators and cannot establish individual burnout.

## License

MIT License