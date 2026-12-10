# Add a hosted test bundle to the runner's checkout after the device archive is finished.
require 'xcodeproj'
path = 'native/worker/ios/Koretail.xcodeproj'
project = Xcodeproj::Project.open(path)
# The minimal shipping project omits the conventional empty projectDirPath.
project.root_object.project_dir_path = ''
project.root_object.project_root = ''
app = project.targets.find { |target| target.name == 'Koretail' }
tests = project.new_target(:unit_test_bundle, 'IPhoneReviewTests', :ios, '16.0')
tests.add_dependency(app)
file = project.main_group.new_file('qa/IPhoneReviewTests.swift')
tests.source_build_phase.add_file_reference(file)
tests.build_configurations.each do |config|
  config.build_settings.merge!({
    'TEST_HOST' => '$(BUILT_PRODUCTS_DIR)/Koretail.app/Koretail',
    'BUNDLE_LOADER' => '$(TEST_HOST)', 'GENERATE_INFOPLIST_FILE' => 'YES',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.koretaildata.worker.reviewtests',
    'SWIFT_VERSION' => '5.0', 'TARGETED_DEVICE_FAMILY' => '1',
    'IPHONEOS_DEPLOYMENT_TARGET' => '16.0'
  })
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(app)
scheme.add_test_target(tests)
scheme.set_launch_target(app)
scheme.test_action.build_configuration = 'Release'
scheme.save_as(path, 'IPhoneReview', true)
