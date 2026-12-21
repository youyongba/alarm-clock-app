/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import MobileApp from '@/mobile/MobileApp.jsx';

/**
 * 移动端独立页面入口组件
 * 规范路径: src/pages/mobile/index.jsx
 */
export default function MobilePage(props) {
  return <MobileApp {...props} />;
}
