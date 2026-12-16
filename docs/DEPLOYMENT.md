# Deploying to AWS (S3 + CloudFront)

The application is a static site. Deployment is: build, upload to a private S3 bucket,
serve it through CloudFront with Origin Access Control, invalidate `index.html`.

**Nothing in this repository provisions resources automatically.** Running the commands below is a
decision you make deliberately with your own AWS account. The project ships the template and the
scripts, not a deployment.

No AWS Amplify, no API Gateway, no Route 53, no backend. The browser does all the work.

---

## 1. What gets created

`infra/cloudformation.yaml` creates:

| Resource | Purpose |
| --- | --- |
| `SiteBucket` | Private bucket holding the build. Block Public Access on, SSE-S3, versioned, noncurrent versions expire after 30 days. |
| `LogBucket` | Optional S3 access logs, expiring after 90 days. |
| `OriginAccessControl` | SigV4 OAC — CloudFront signs origin requests, so the bucket stays private and no legacy OAI exists. |
| `BucketPolicy` | Allows `cloudfront.amazonaws.com` to `s3:GetObject` **only** from this distribution's ARN. |
| `Distribution` | CDN, HTTPS-only, HTTP/2 + HTTP/3, compression, SPA error handling, security headers. |
| `ResponseHeadersPolicy` | CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP. |
| `Certificate` | Optional ACM certificate in `us-east-1`, issued only when `CustomDomain` is set. |
| `ErrorRateAlarm`, `OriginLatencyAlarm` | Optional CloudWatch alarms on the two CDN metrics that actually matter. |

### SPA routing

CloudFront returns `index.html` with **HTTP 200** for origin 403 and 404. That is how deep links
(`/labs/vpc`, `/library/s3`) work on a static host without a server. The error-caching TTL is 10
seconds so a broken deploy is not cached for an hour.

### Caching strategy

| Path | Cache policy | Why |
| --- | --- | --- |
| `/assets/*` | `CachingOptimized`, one year, immutable | Vite emits content-hashed filenames; a changed file is a changed name. |
| `/index.html`, `/`, `/favicon.svg` | No cache, must revalidate | The shell must point at the current asset hashes immediately. |
| `/robots.txt`, `/sitemap.xml` | No cache, must revalidate | Crawler-readable, unhashed, and they change whenever the origin or the route set changes. |
| `/og-image.png` | No cache, must revalidate | Unhashed, and it is regenerated (`npm run og:image`) whenever the identity changes. A day-long cache would leave old share cards in place; the file is 135 kB and fetched only by crawlers and share fetchers. |
| Invalidation | `/index.html` and `/` only | Every other unhashed file is `no-cache`, so it is revalidated on the next request; invalidating hashed assets is wasted money. |

### Before the first deploy: set the origin

Three places name the deployment origin. Two of them cannot be fixed at runtime:

| Place | How it is set |
| --- | --- |
| `public/robots.txt` → `Sitemap:` | **Edit the file** to your origin, then rebuild. |
| `public/sitemap.xml` → every `<loc>` | **Edit the file** to your origin (and the `<lastmod>` dates), then rebuild. |
| Canonical link, `og:url`, `og:image` | Written at runtime by `src/app/seo/meta.ts`: `VITE_APP_URL` when the build was given one, otherwise the origin the page was served from. Nothing to edit. |

`node scripts/deploy.mjs` prints a warning when either file still holds
`https://aws-cloud-playground.example.com`, and exits non-zero when it is passed
`--require-origin` — use that flag in CI so a placeholder origin cannot reach production
unnoticed. (A wrong `<loc>` is a hint a crawler ignores; a wrong canonical would be worse, which
is why the canonical is never hard-coded in `index.html`.)

One more placeholder is worth replacing at the same time: `APP.repositoryUrl` in
`src/lib/constants.ts` (also `repository` in `package.json`) points at
`https://github.com/your-org/aws-cloud-playground`. The footer's "Source on GitHub" link and the
legal pages' contact route both use it, so a published build should name the repository that
actually exists. No script checks this one — nothing in the build can know which repository is
correct.

---

## 2. Prerequisites

- An AWS account and a deployment identity (an assumed role via SSO is recommended over long-lived keys).
- AWS CLI v2 configured (`aws sts get-caller-identity` must succeed).
- Node.js 20.19+ and `npm` for the build.
- A domain **only** if you want one; CloudFront's own domain works without any DNS setup.

---

## 3. Deploy the stack

```bash
aws cloudformation deploy \
  --template-file infra/cloudformation.yaml \
  --stack-name aws-cloud-playground \
  --region us-east-1 \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides ProjectName=aws-cloud-playground
```

With a custom domain:

```bash
aws cloudformation deploy \
  --template-file infra/cloudformation.yaml \
  --stack-name aws-cloud-playground \
  --region us-east-1 \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
      ProjectName=aws-cloud-playground \
      CustomDomain=play.example.com \
      HostedZoneId=Z0123456789ABCDEFGHIJ
```

`HostedZoneId` is optional and only used for automatic ACM DNS validation. Without it, create the
validation record printed by `aws acm describe-certificate` yourself, then continue. Route 53 is not
required — any DNS provider can host the CNAME to CloudFront.

Read the outputs:

```bash
aws cloudformation describe-stacks \
  --stack-name aws-cloud-playground \
  --query 'Stacks[0].Outputs' --output table
```

---

## 4. Publish the build

```bash
npm run build
node scripts/deploy.mjs \
  --bucket "$(aws cloudformation describe-stacks --stack-name aws-cloud-playground --query 'Stacks[0].Outputs[?OutputKey==`BucketName`].OutputValue' --output text)" \
  --distribution "$(aws cloudformation describe-stacks --stack-name aws-cloud-playground --query 'Stacks[0].Outputs[?OutputKey==`DistributionId`].OutputValue' --output text)"
```

The script:

1. runs `npm run build` (skip with `--skip-build`),
2. checks `dist/robots.txt` and `dist/sitemap.xml` for the placeholder origin and warns (or, with
   `--require-origin`, stops before uploading anything),
3. uploads `dist/assets/**` first with `max-age=31536000,immutable`,
4. uploads everything else with `no-cache, must-revalidate`, deleting removed files,
5. re-uploads `index.html` with an explicit `text/html; charset=utf-8` content type,
6. creates an invalidation for `/index.html` and `/`.

Add `--dry-run` to print the AWS CLI commands without executing them.

Before publishing a new build, `npm run check:links` crawls the preview server and fails on a
broken internal link, a route that renders no `h1`, an empty title or a 4xx asset — the checks a
static host cannot make for you.

---

## 5. Cache invalidation, manually

```bash
aws cloudfront create-invalidation \
  --distribution-id <DISTRIBUTION_ID> \
  --paths "/index.html" "/"
```

New deployments from a new build already get fresh hashed assets, so invalidating `/assets/*` is
unnecessary. If you ever must, note that CloudFront gives 1,000 invalidation paths per month free.

---

## 6. Required IAM permissions

Create a deployment role with exactly this and nothing more. The first block is for the one-time
stack creation, the second is what day-to-day publishing needs.

**Publishing (what the CI role should have):**

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ListBucket",
      "Effect": "Allow",
      "Action": ["s3:ListBucket", "s3:GetBucketLocation"],
      "Resource": "arn:aws:s3:::aws-cloud-playground-site-<account>-us-east-1"
    },
    {
      "Sid": "WriteObjects",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:PutObjectAcl", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::aws-cloud-playground-site-<account>-us-east-1/*"
    },
    {
      "Sid": "Invalidate",
      "Effect": "Allow",
      "Action": ["cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"],
      "Resource": "arn:aws:cloudfront::<account>:distribution/<DISTRIBUTION_ID>"
    }
  ]
}
```

**One-time provisioning (run by a human, or by a break-glass role):**

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "cloudformation:CreateStack",
        "cloudformation:UpdateStack",
        "cloudformation:DescribeStacks",
        "cloudformation:DescribeStackEvents",
        "cloudformation:GetTemplateSummary"
      ],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": [
        "s3:CreateBucket",
        "s3:PutBucketPolicy",
        "s3:PutBucketVersioning",
        "s3:PutBucketEncryption",
        "s3:PutBucketPublicAccessBlock",
        "s3:PutBucketOwnershipControls",
        "s3:PutBucketLogging",
        "s3:PutLifecycleConfiguration",
        "s3:PutBucketTagging"
      ],
      "Resource": ["arn:aws:s3:::aws-cloud-playground-*"]
    },
    {
      "Effect": "Allow",
      "Action": [
        "cloudfront:CreateDistribution",
        "cloudfront:UpdateDistribution",
        "cloudfront:GetDistribution",
        "cloudfront:CreateOriginAccessControl",
        "cloudfront:CreateResponseHeadersPolicy",
        "cloudfront:TagResource"
      ],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": ["acm:RequestCertificate", "acm:DescribeCertificate", "acm:AddTagsToCertificate"],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": ["cloudwatch:PutMetricAlarm", "cloudwatch:DeleteAlarms"],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": ["iam:PassRole"],
      "Resource": "arn:aws:iam::<account>:role/*",
      "Condition": { "StringEquals": { "iam:PassedToService": "cloudformation.amazonaws.com" } }
    }
  ]
}
```

Avoid `AdministratorAccess`. The template creates no IAM roles beyond what CloudFormation itself
requires, which is why `CAPABILITY_IAM` is the only capability needed.

---

## 7. Environment configuration

The application runs with **no environment variables**. Everything is optional and baked in at build
time (Vite inlines `import.meta.env` at build, so changing one means rebuilding):

| Variable | Default | Effect |
| --- | --- | --- |
| `VITE_APP_URL` | unset | Canonical origin for metadata: canonical link, `og:url` and `og:image`. Unset means "use the origin the page was served from", which is correct for a preview or a fork. A trailing slash is ignored. |
| `VITE_CDN_DOMAIN` | unset | Displayed in deployment notes and the footer readout. |
| `VITE_DEFAULT_REGION` | `us-east-1` | Region the simulated console opens in. |

Copy `.env.example` to `.env` locally. **Never commit `.env`.** There are no secrets to configure:
the project has no AWS credentials, no API keys and no third-party service tokens, by design.

---

## 8. Monitoring (optional)

CloudFront publishes `AWS/CloudFront` metrics in **us-east-1**, regardless of the distribution's
origin region. The template creates two alarms:

- `5xxErrorRate > 1%` for two consecutive 5-minute periods — a deploy broke the origin or the policy.
- `OriginLatency p90 > 3s` — the CDN is fine and S3 is slow, which in practice means a bad asset path.

Useful additions you can wire yourself without changing the application:

- CloudFront standard access logs to the `LogBucket` (`EnableAccessLogs=true`), queried with Athena.
- CloudFront real-time logs or CloudWatch metrics for cache-hit ratio and bytes downloaded.
- AWS WAF on the distribution if the site is ever exposed to abuse; the app itself has no
  authenticated surface, so WAF is about availability, not access control.

Where the browser reports errors, `ErrorBoundary` writes them to the console only. No telemetry is
sent anywhere, and no personal data is collected at any point.

---

## 9. Security notes for operators

- Serve only over HTTPS: the distribution redirects HTTP, and HSTS with a two-year max-age is set.
- Keep Block Public Access enabled on the bucket. OAC means the bucket never needs a public policy.
- The CSP allows `style-src 'unsafe-inline'` because React sets element `style` attributes (for
  example the altitude-rail needle transform). `script-src` stays `'self'` with no `unsafe-inline`,
  which is the rule that matters. If you later add an inline `<script>`, fix the code, not the CSP.
- `connect-src 'self'` states what is true: the application makes no outbound network requests.
- Rotate nothing: there are no secrets in the artifact. Confirm with
  `grep -riE "AKIA|aws_secret|api[_-]?key" dist/` before publishing.
- Versioning on the bucket is your rollback. To roll back, move the previous object versions into
  place with `aws s3api copy-object --copy-source <bucket>/<key>?versionId=<id>` and invalidate.

---

## 10. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Blank page, 403 in console for assets | Bucket policy or OAC mismatch | Confirm `AWS:SourceArn` equals the distribution ARN; redeploy the stack if the distribution was recreated. |
| Deep link 404s at the edge | Custom error responses missing | Re-apply the stack; both 403 and 404 must map to `/index.html` with response code 200. |
| Old UI after deploy | `index.html` cached | Check the invalidation completed; confirm `Cache-Control: no-cache` on `index.html`. |
| Fonts or favicon 404 | `base: './'` asset paths with a nested upload prefix | Upload `dist/` to the bucket root, not to a sub-prefix. |
| CSP blocks something | New inline script or external host | Fix the code; do not widen `script-src` without a documented reason. |
