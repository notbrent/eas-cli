import { vol } from 'memfs';
import path from 'path';

import {
  findApplicationTargetById,
  findDependencyTargets,
  findEmbeddedProductNotBuiltBy,
  findWatchOnlyAppContainer,
  getBuildConfigurations,
  openXcodeProject,
} from '../pbxproj';

const originalFs = jest.requireActual('fs');

const APPLICATION_TARGET_ID = '2870BA69F546F142D461562E';
const FRAMEWORK_TARGET_ID = 'BBCC7F97904CEBE3743A2D6F';
const AGGREGATE_TARGET_ID = 'AA0972AD056CF1AA745384D9';
const APPLICATION_TARGET = { id: APPLICATION_TARGET_ID, name: 'NativeApp' };
const WIDGET_TARGET = { id: '5CAE5500641C3F327B201839', name: 'Widget' };

const FIXTURE_PBXPROJ: string = originalFs.readFileSync(
  path.join(__dirname, 'fixtures/app.pbxproj'),
  'utf-8'
);

function openFixtureProject(
  pbxproj: string = FIXTURE_PBXPROJ
): ReturnType<typeof openXcodeProject> {
  vol.fromJSON({ '/project/NativeApp.xcodeproj/project.pbxproj': pbxproj });
  return openXcodeProject('/project/NativeApp.xcodeproj');
}

const PBXPROJ_WITH_EMBEDDED_FILE = FIXTURE_PBXPROJ.replace(
  '/* Begin PBXBuildFile section */',
  `/* Begin PBXBuildFile section */
		EEEE00000000000000000001 /* Embedded */ = {isa = PBXBuildFile; fileRef = EEEE00000000000000000002 /* Embedded */; };`
).replace(
  '31175A6A1677527EEB0EED05 /* Widget.appex in Embed Foundation Extensions */,',
  `31175A6A1677527EEB0EED05 /* Widget.appex in Embed Foundation Extensions */,
				EEEE00000000000000000001 /* Embedded */,`
);

function embedProductOfReferencedProject(productPath: string): string {
  return PBXPROJ_WITH_EMBEDDED_FILE.replace(
    '/* Begin PBXResourcesBuildPhase section */',
    `/* Begin PBXReferenceProxy section */
		EEEE00000000000000000002 /* Embedded */ = {
			isa = PBXReferenceProxy;
			fileType = wrapper;
			path = ${productPath};
			remoteRef = EEEE00000000000000000003 /* PBXContainerItemProxy */;
			sourceTree = BUILT_PRODUCTS_DIR;
		};
/* End PBXReferenceProxy section */

/* Begin PBXResourcesBuildPhase section */`
  );
}

function embedFile(filePath: string, sourceTree: string): string {
  return PBXPROJ_WITH_EMBEDDED_FILE.replace(
    '/* Begin PBXFileReference section */',
    `/* Begin PBXFileReference section */
		EEEE00000000000000000002 /* Embedded */ = {isa = PBXFileReference; path = ${filePath}; sourceTree = ${sourceTree}; };`
  );
}

afterEach(() => {
  vol.reset();
});

describe(openXcodeProject, () => {
  it('fails with the path when the project file cannot be parsed', () => {
    vol.fromJSON({ '/project/Broken.xcodeproj/project.pbxproj': 'not a project file' });

    expect(() => openXcodeProject('/project/Broken.xcodeproj')).toThrow(
      expect.objectContaining({
        errorCode: 'XCODE_PROJECT_UNREADABLE',
        message: expect.stringContaining('/project/Broken.xcodeproj/project.pbxproj'),
      })
    );
  });
});

describe(findApplicationTargetById, () => {
  it('returns an application target', () => {
    expect(findApplicationTargetById(openFixtureProject(), APPLICATION_TARGET_ID)).toEqual({
      id: APPLICATION_TARGET_ID,
      name: 'NativeApp',
    });
  });

  it.each([
    ['a framework target', FRAMEWORK_TARGET_ID],
    ['an aggregate target', AGGREGATE_TARGET_ID],
    ['an unknown id', 'UNKNOWN'],
  ])('returns nothing for %s', (_description, targetId) => {
    expect(findApplicationTargetById(openFixtureProject(), targetId)).toBeUndefined();
  });

  it('returns nothing for a project that has no native target', () => {
    const pbxprojWithoutNativeTargets = FIXTURE_PBXPROJ.replace(
      /\/\* Begin PBXNativeTarget section \*\/[\s\S]*\/\* End PBXNativeTarget section \*\/\n/,
      ''
    );

    expect(
      findApplicationTargetById(
        openFixtureProject(pbxprojWithoutNativeTargets),
        APPLICATION_TARGET_ID
      )
    ).toBeUndefined();
  });
});

describe(findWatchOnlyAppContainer, () => {
  const WATCH_ONLY_APP_CONTAINER_TARGET_ID = 'CCCC00000000000000000001';
  const APPLICATION_PRODUCT_ID = 'AA231F722FEC2EB357212099';
  const WIDGET_PRODUCT_ID = '51A5C364F3CFE932AF83CAB2';

  function addWatchOnlyAppContainerThatEmbeds(productId: string): string {
    return FIXTURE_PBXPROJ.replace(
      '/* Begin PBXBuildFile section */',
      `/* Begin PBXBuildFile section */
		CCCC00000000000000000003 /* Embedded in Embed Watch Content */ = {isa = PBXBuildFile; fileRef = ${productId}; };`
    )
      .replace(
        '/* Begin PBXCopyFilesBuildPhase section */',
        `/* Begin PBXCopyFilesBuildPhase section */
		CCCC00000000000000000002 /* Embed Watch Content */ = {
			isa = PBXCopyFilesBuildPhase;
			dstPath = "$(CONTENTS_FOLDER_PATH)/Watch";
			dstSubfolderSpec = 16;
			files = (
				CCCC00000000000000000003 /* Embedded in Embed Watch Content */,
			);
		};`
      )
      .replace(
        '/* Begin PBXNativeTarget section */',
        `/* Begin PBXNativeTarget section */
		${WATCH_ONLY_APP_CONTAINER_TARGET_ID} /* NativeWatch */ = {
			isa = PBXNativeTarget;
			buildPhases = (
				CCCC00000000000000000002 /* Embed Watch Content */,
			);
			name = NativeWatch;
			productType = "com.apple.product-type.application.watchapp2-container";
		};`
      );
  }

  it('returns the watch-only app container target that embeds the product of the target', () => {
    expect(
      findWatchOnlyAppContainer(
        openFixtureProject(addWatchOnlyAppContainerThatEmbeds(APPLICATION_PRODUCT_ID)),
        APPLICATION_TARGET_ID
      )
    ).toEqual({ id: WATCH_ONLY_APP_CONTAINER_TARGET_ID, name: 'NativeWatch' });
  });

  it.each([
    [
      'only an application target embeds the product of the target',
      FIXTURE_PBXPROJ,
      WIDGET_TARGET.id,
    ],
    [
      'the watch-only app container embeds the product of another target',
      addWatchOnlyAppContainerThatEmbeds(WIDGET_PRODUCT_ID),
      APPLICATION_TARGET_ID,
    ],
    [
      'the target is unknown',
      addWatchOnlyAppContainerThatEmbeds(APPLICATION_PRODUCT_ID),
      'UNKNOWN',
    ],
  ])('returns nothing when %s', (_description, pbxproj, targetId) => {
    expect(findWatchOnlyAppContainer(openFixtureProject(pbxproj), targetId)).toBeUndefined();
  });
});

describe(findDependencyTargets, () => {
  it('returns the targets a target depends on at any depth, without aggregate targets and Swift package products', () => {
    expect(findDependencyTargets(openFixtureProject(), APPLICATION_TARGET_ID)).toEqual([
      { id: '5CAE5500641C3F327B201839', name: 'Widget' },
      { id: FRAMEWORK_TARGET_ID, name: 'Core' },
      { id: '296D4EDB5005323FF2B08181', name: 'Support' },
    ]);
  });
});

describe(findEmbeddedProductNotBuiltBy, () => {
  it('returns nothing when the targets build every product they embed', () => {
    expect(
      findEmbeddedProductNotBuiltBy(openFixtureProject(), [APPLICATION_TARGET, WIDGET_TARGET])
    ).toBeUndefined();
  });

  it.each([
    [
      'an app extension that a referenced project builds',
      embedProductOfReferencedProject('"Share Sheet.appex"'),
      'Share Sheet.appex',
    ],
    [
      'an app extension that a referenced project builds with the name of a product of the targets',
      embedProductOfReferencedProject('Widget.appex'),
      'Widget.appex',
    ],
    [
      'an app that is taken from the build products directory',
      embedFile('Clip.app', 'BUILT_PRODUCTS_DIR'),
      'Clip.app',
    ],
    [
      'an app extension with the name of a product of the targets, in another directory of the build products',
      embedFile('Partner/Widget.appex', 'BUILT_PRODUCTS_DIR'),
      'Partner/Widget.appex',
    ],
  ])('returns %s', (_description, pbxproj, productPath) => {
    expect(
      findEmbeddedProductNotBuiltBy(openFixtureProject(pbxproj), [
        APPLICATION_TARGET,
        WIDGET_TARGET,
      ])
    ).toEqual({ targetName: 'NativeApp', productPath });
  });

  it('returns the product of a target that is not one of the given targets', () => {
    expect(findEmbeddedProductNotBuiltBy(openFixtureProject(), [APPLICATION_TARGET])).toEqual({
      targetName: 'NativeApp',
      productPath: 'Widget.appex',
    });
  });

  it.each([
    [
      'a framework that a referenced project builds',
      embedProductOfReferencedProject('Shared.framework'),
    ],
    ['an app extension that is stored in the repository', embedFile('Old.appex', '"<group>"')],
    [
      'a second reference to the product of one of the targets',
      embedFile('Widget.appex', 'BUILT_PRODUCTS_DIR'),
    ],
  ])('ignores %s', (_description, pbxproj) => {
    expect(
      findEmbeddedProductNotBuiltBy(openFixtureProject(pbxproj), [
        APPLICATION_TARGET,
        WIDGET_TARGET,
      ])
    ).toBeUndefined();
  });
});

describe(getBuildConfigurations, () => {
  it('returns the build configurations of a target', () => {
    expect(
      getBuildConfigurations(openFixtureProject(), APPLICATION_TARGET_ID).map(({ name }) => name)
    ).toEqual(['Debug', 'Release']);
  });
});
