/**
 * Example repositories and typed loader for the 10-repository benchmark JSON suite.
 */

import rawBenchmark from './benchmark.json';

export const APP_VERSION = '2.0.0';

export interface ExampleRepo {
  label: string;
  fullName: string;
  url: string;
  language: string;
  note: string;
}

export const EXAMPLE_REPOS: ExampleRepo[] = [
  {
    label: 'developit/mitt',
    fullName: 'developit/mitt',
    url: 'https://github.com/developit/mitt',
    language: 'TypeScript',
    note: 'Tiny event emitter (~200 bytes)',
  },
  {
    label: 'bottlepy/bottle',
    fullName: 'bottlepy/bottle',
    url: 'https://github.com/bottlepy/bottle',
    language: 'Python',
    note: 'Single-file web microframework',
  },
  {
    label: 'kelseyhightower/envconfig',
    fullName: 'kelseyhightower/envconfig',
    url: 'https://github.com/kelseyhightower/envconfig',
    language: 'Go',
    note: 'Populate structs from environment variables',
  },
];

export interface BenchmarkFact {
  fact: string;
  category: 'Entry point' | 'Concept' | 'Setup' | 'Language' | 'API';
}

export interface BenchmarkRepoSpec {
  fullName: string;
  url: string;
  language: string;
  description: string;
  expectedFacts: BenchmarkFact[];
}

export const BENCHMARK_REPOS: BenchmarkRepoSpec[] = rawBenchmark as BenchmarkRepoSpec[];
