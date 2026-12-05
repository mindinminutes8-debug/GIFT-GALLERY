import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  applySeoToDocument,
  DEFAULT_SEO_SETTINGS,
  subscribeSeoSettings,
} from '../services/seoService';
import { SeoSettings } from '../types/store';

export const DynamicSeoHead: React.FC = () => {
  const { pathname } = useLocation();
  const [seo, setSeo] = useState<SeoSettings>(DEFAULT_SEO_SETTINGS);

  useEffect(() => {
    const unsub = subscribeSeoSettings(
      (nextSeo) => {
        setSeo(nextSeo);
      },
      () => {
        // Keep defaults on transient offline read
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    applySeoToDocument(seo, pathname);
  }, [seo, pathname]);

  return null;
};
