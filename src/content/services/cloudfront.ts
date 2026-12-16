import type { ServiceEntry } from '../types';

/** Amazon CloudFront: the CDN layer the deployment uses in front of an S3 bucket. */
export const cloudfrontService: ServiceEntry = {
  schemaVersion: 1,
  id: 'cloudfront',
  name: 'Amazon CloudFront',
  shortName: 'CloudFront',
  category: 'network',
  difficulty: 'intermediate',
  oneLiner: 'Content delivery network that caches responses at edge locations near your users',
  whatItDoes:
    'A CloudFront distribution sits in front of one or more origins such as an S3 bucket, an Application Load Balancer or an HTTP endpoint, and caches responses at edge locations around the world. A request is matched against a cache behaviour by path pattern, and the edge either serves a cached object or forwards the request to the origin. The distribution hostname plus a TLS certificate is what clients actually connect to.',
  whenToUse: [
    'Serve static assets and downloads to users far from the origin Region',
    'Publish a private S3 bucket without making the bucket public, using an origin access control',
    'Terminate TLS at the edge with an ACM certificate issued in us-east-1',
    'Put AWS WAF, geo restriction or signed URLs in front of content you must control',
    'Cut origin load for a file that thousands of users request in the same minute',
  ],
  whenNotToUse: [
    'Do not cache responses that differ per user unless you add the varying values to the cache key, or you will serve one user data to another',
    'Do not treat CloudFront as a compute service; CloudFront Functions and Lambda@Edge run request-scoped code, not background jobs',
    'Do not expect CloudFront to authenticate users by itself; it forwards requests, so WAF, signed URLs or an authorizer has to decide',
  ],
  keyConcepts: [
    {
      term: 'Distribution',
      definition:
        'The CloudFront resource: its origins, cache behaviours, certificate and alternate domain names',
    },
    {
      term: 'Origin',
      definition:
        'The source of content, such as an S3 bucket, an Application Load Balancer or any HTTP endpoint',
    },
    {
      term: 'Cache behaviour',
      definition:
        'A path-pattern rule that selects the origin, the cache policy, the TTLs and which headers, cookies and query strings are forwarded',
    },
    {
      term: 'Cache key',
      definition:
        'The path plus whatever the cache policy includes, such as selected headers; everything else is normalized away',
    },
    {
      term: 'TTL',
      definition:
        'The minimum, default and maximum time an object may stay cached, configured in the cache policy',
    },
    {
      term: 'Invalidation',
      definition:
        'A request to mark cached paths stale before their TTL expires; the first 1,000 paths each month are free',
    },
    {
      term: 'Origin access control',
      definition:
        'The signed-request mechanism that lets CloudFront read a private S3 bucket without the bucket being public',
    },
    {
      term: 'Signed URL or cookie',
      definition:
        'An expiring signature that allows a specific viewer to fetch restricted content',
    },
  ],
  practicalExample:
    'Point a distribution at a private bucket: keep Block Public Access on, create an origin access control, attach it to the origin for acp-labs-site-1f4c9d, and add a bucket policy that allows s3:GetObject only when aws:SourceArn matches the distribution ARN. Give HTML a one-minute TTL and hashed asset filenames a one-year TTL, so a deploy only has to invalidate the HTML entry point and the assets stay cached.',
  relatedServices: [
    {
      id: 's3',
      why: 'An S3 bucket is the most common origin, and an origin access control keeps it private',
    },
    {
      id: 'acm',
      why: 'The certificate for a distribution must be issued in us-east-1, whatever Region the origin is in',
    },
    {
      id: 'route-53',
      why: 'An alias record points your own domain at the distribution, so clients never see the CloudFront hostname',
    },
    {
      id: 'elb',
      why: 'An Application Load Balancer can be an origin for dynamic content that is not cached',
    },
  ],
  costDrivers: [
    'Data transfer out from edge locations, priced by Region and reduced by cheaper price classes',
    'HTTPS requests, charged per 10,000',
    'Invalidation requests beyond the free monthly allowance',
    'Origin fetches on every cache miss, which also bill at the origin',
    'CloudFront Functions and Lambda@Edge invocations',
  ],
  commonMistakes: [
    {
      mistake: 'Leaving the default 24-hour TTL on HTML',
      consequence:
        'A deploy stays invisible for up to a day unless you version the filenames or invalidate the path',
    },
    {
      mistake: 'Requesting the certificate in the origin Region',
      consequence:
        'CloudFront only accepts certificates from us-east-1, so the distribution cannot use the one you issued elsewhere',
    },
    {
      mistake: 'Keeping the bucket public and adding CloudFront later',
      consequence:
        'The bucket stays readable directly, so the edge adds speed but no access control; an origin access control plus a bucket policy is what closes it',
    },
    {
      mistake: 'Invalidating /* on every deploy',
      consequence:
        'Every object has to be fetched from the origin again at once, which is the load spike the cache existed to absorb',
    },
  ],
  interviewQuestions: [
    {
      question: 'How does CloudFront read a private S3 bucket without making the bucket public?',
      answer:
        'You create an origin access control on the distribution and a bucket policy that allows s3:GetObject to the CloudFront service principal with a Condition on aws:SourceArn matching the distribution. CloudFront signs each origin request with SigV4, so the bucket stays private and direct requests to the bucket are denied. Origin access identity is the earlier mechanism and new distributions should use origin access control.',
    },
    {
      question: 'You deployed new content but users still see the old page. Why?',
      answer:
        'The object was still inside its TTL, or the request matched a cache behaviour whose path pattern you did not expect. Check the cache policy TTLs, whether the path matches a more specific behaviour, and whether the request carried headers or query strings that change the cache key. The durable fix is content-hashed filenames with a short TTL on the HTML, so a deploy changes the URL instead of the cache.',
    },
    {
      question: 'When does CloudFront not help?',
      answer:
        'When almost nothing is cacheable. If every response is unique per user and per second, the edge mainly adds a network hop to your origin and you should look at the origin and the data model instead. Measure the cache hit ratio before and after; a distribution with a low hit ratio costs transfer and buys little.',
    },
  ],
  docsUrl:
    'https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html',
};
