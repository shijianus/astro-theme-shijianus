import type { APIRoute, GetStaticPaths } from 'astro';
import { OFFICIAL_LAB_EXPERIMENTS } from '../../../data/lab-experiments';

export const prerender = true;

export const getStaticPaths = (() =>
  OFFICIAL_LAB_EXPERIMENTS.map(({ slug, title, subtitle, principles, files }) => ({
    params: { slug },
    props: { slug, title, subtitle, principles, files },
  }))
) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => Response.json(props);
