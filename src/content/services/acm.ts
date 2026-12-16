import type { ServiceEntry } from '../types';

/** AWS Certificate Manager: certificate issuance, validation and renewal. */
export const acmService: ServiceEntry = {
  schemaVersion: 1,
  id: 'acm',
  name: 'AWS Certificate Manager',
  shortName: 'ACM',
  category: 'security',
  difficulty: 'foundation',
  oneLiner: 'Free public TLS certificates for AWS load balancers, distributions and APIs',
  whatItDoes:
    'ACM issues, validates and renews public TLS certificates for services that integrate with it, such as Elastic Load Balancing, CloudFront and API Gateway. You prove control of the domain with a DNS record or an email, and ACM renews the certificate automatically while it is validated and in use. Internal certificates come from ACM Private CA, which is a separate paid authority.',
  whenToUse: [
    'Terminate TLS on an Application Load Balancer with a certificate you do not renew by hand',
    'Serve HTTPS from a CloudFront distribution with a certificate issued in us-east-1',
    'Cover several hostnames on one certificate with subject alternative names',
    'Issue internal certificates from a private CA for service-to-service traffic',
  ],
  whenNotToUse: [
    'Do not use ACM for a certificate you must install on an instance or export elsewhere; public certificates cannot be exported',
    'Do not request a public certificate for a name that only resolves inside your VPC; use a private CA',
    'Do not import a self-signed certificate into production when ACM can issue and renew a managed one',
  ],
  keyConcepts: [
    {
      term: 'Public certificate',
      definition:
        'A certificate for a domain you control, usable only on ACM-integrated services and provided at no cost',
    },
    {
      term: 'Validation',
      definition:
        'The DNS record or approval email that proves you control the domain; DNS validation is the only kind that renews unattended',
    },
    {
      term: 'Renewal',
      definition:
        'ACM renews a managed certificate automatically when it is DNS-validated and still associated with a service',
    },
    {
      term: 'Subject alternative name',
      definition:
        'An extra hostname on the same certificate, so one certificate can cover www and the zone apex together',
    },
    {
      term: 'Wildcard certificate',
      definition:
        'A certificate for *.example.com that covers one label only, so api.eu.example.com needs its own name',
    },
    {
      term: 'ACM Private CA',
      definition:
        'A private certificate authority you operate for internal TLS, billed per authority per month and per certificate issued',
    },
    {
      term: 'Region',
      definition:
        'Certificates are regional, and a certificate for CloudFront must be issued in us-east-1 whatever Region the origin is in',
    },
  ],
  practicalExample:
    'Request a certificate for example.com with a subject alternative name for www.example.com, choose DNS validation, and let ACM write the CNAME records into the Route 53 hosted zone. Once the status is issued, select the certificate on the load balancer listener for port 443. Because validation is by DNS and the certificate stays attached to a listener, ACM renews it automatically about 60 days before it expires.',
  relatedServices: [
    {
      id: 'elb',
      why: 'An HTTPS listener takes its certificate from ACM, and renewal is only automatic while the certificate is in use',
    },
    {
      id: 'cloudfront',
      why: 'A distribution needs its certificate in us-east-1 and an alternate domain name that matches the certificate',
    },
    {
      id: 'route-53',
      why: 'The DNS validation record lives in the hosted zone, and if it is deleted the renewal fails later',
    },
  ],
  costDrivers: [
    'Public certificates for ACM-integrated services have no charge',
    'Imported certificates cost nothing to use, but validation and renewal are yours to arrange',
    'ACM Private CA bills per authority per month plus a charge per certificate issued',
    'The DNS validation records and the hosted zone they live in bill as ordinary Route 53 records',
  ],
  commonMistakes: [
    {
      mistake: 'Requesting the certificate in the origin Region for a CloudFront distribution',
      consequence:
        'CloudFront only accepts certificates from us-east-1, so the distribution cannot use the certificate you issued',
    },
    {
      mistake: 'Choosing email validation and later losing access to that mailbox',
      consequence:
        'Email-validated certificates cannot renew themselves, so the certificate reaches expiry and the listener starts failing TLS handshakes',
    },
    {
      mistake: 'Trying to export a public certificate to install on an instance',
      consequence:
        'ACM public certificates cannot be exported; terminate TLS at the load balancer, or use a private CA when the certificate must be on the host',
    },
    {
      mistake: 'Covering api.eu.example.com with a *.example.com wildcard',
      consequence:
        'A wildcard matches one label only, so the deeper name fails validation and needs its own subject alternative name',
    },
  ],
  interviewQuestions: [
    {
      question: 'A managed certificate did not renew and is about to expire. What do you check?',
      answer:
        'Whether it was DNS-validated and whether the certificate is still associated with a service, because both are required for automatic renewal. Then confirm the validation CNAME still exists in the hosted zone: if the zone was recreated or the record deleted, ACM cannot re-validate. Email-validated certificates never renew automatically, so they must be replaced by a DNS-validated one.',
    },
    {
      question: 'Why must a CloudFront certificate live in us-east-1?',
      answer:
        'CloudFront is a global service and its control plane, including certificate selection, runs in us-east-1. The distribution only reads certificates from that Region. The origin can be in any Region, and nothing about the origin changes where the certificate is issued.',
    },
    {
      question: 'When do you need ACM Private CA instead of the free public certificates?',
      answer:
        'When the names are not publicly resolvable, or when you need certificates you control end to end, including mutual TLS between internal services. A private CA costs money per authority per month plus per certificate, so it is chosen for internal PKI requirements rather than to save operational effort.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/acm/latest/userguide/acm-overview.html',
};
