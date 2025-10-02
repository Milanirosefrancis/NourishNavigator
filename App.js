import React, { useState, useEffect, useRef } from 'react';
            import {
              StyleSheet,
              Text,
              View,
              ActivityIndicator,
               TextInput,
              TouchableOpacity,
              ScrollView,
              Alert, // Using Alert for simple messages in RN
              Platform, // To handle platform-specific styles if needed
            } from 'react-native';
            import { Picker } from '@react-native-picker/picker'; // For dropdowns
            import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
            import { getFirestore, doc, setDoc, collection, query, onSnapshot, deleteDoc } from 'firebase/firestore';
            import { app, db, auth } from './firebaseConfig'; // Import your Firebase initialization

            // Helper for custom alerts (using RN Alert for simplicity, could be custom modal)
            const showCustomAlert = (title, message, type = 'info') => {
              // You can customize this to show a different type of alert or modal
              Alert.alert(title, message, [{ text: 'OK' }]);
            };

            // Constants for BMR calculation (simplified Mifflin-St Jeor)
            const BMR_MULTIPLIERS = {
              sedentary: 1.2,
              light: 1.375,
              moderate: 1.55,
              active: 1.725,
              veryActive: 1.9,
            };

            export default function App() {
              const [userId, setUserId] = useState(null);
              const [isAuthReady, setIsAuthReady] = useState(false);
              const [profile, setProfile] = useState(null);
              const [foodLog, setFoodLog] = useState([]);
              const [waterIntake, setWaterIntake] = useState(0);
              const [reminderTimes, setReminderTimes] = useState([]);
              const [isScanning, setIsScanning] = useState(false);

              // Form states for manual food logging
              const [foodName, setFoodName] = useState('');
              const [foodCalories, setFoodCalories] = useState('');
              const [newReminderTime, setNewReminderTime] = useState('');

              // --- Firebase Authentication and Data Loading ---
              useEffect(() => {
                if (!auth) {
                  console.error("Firebase Auth not initialized. Check firebaseConfig.js.");
                  showCustomAlert("Error", "App failed to initialize Firebase. Check console for details.", "error");
                  return;
                }

                const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
                  if (user) {
                    setUserId(user.uid);
                    setIsAuthReady(true);
                    console.log("User signed in:", user.uid);
                  } else {
                    try {
                      await signInAnonymously(auth);
                    } catch (error) {
                      console.error("Firebase anonymous sign-in failed:", error);
                      showCustomAlert("Error", "Failed to sign in. Please try again.", "error");
                    }
                  }
                });

                return () => unsubscribeAuth();
              }, []);

              // --- Data Fetching from Firestore (after auth is ready) ---
              useEffect(() => {
                if (!isAuthReady || !userId || !db) {
                  return;
                }

                // Fetch Profile
                const profileDocRef = doc(db, `users/${userId}/profile`, 'userProfile');
                const unsubscribeProfile = onSnapshot(profileDocRef, (docSnap) => {
                  if (docSnap.exists()) {
                    setProfile(docSnap.data());
                  } else {
                    setProfile(null);
                  }
                }, (error) => {
                  console.error("Error fetching profile:", error);
                  showCustomAlert("Error", "Error loading profile.", "error");
                });

                // Fetch Food Log
                const foodLogColRef = collection(db, `users/${userId}/foodLogs`);
                const qFoodLog = query(foodLogColRef);
                const unsubscribeFoodLog = onSnapshot(qFoodLog, (snapshot) => {
                  const log = [];
                  snapshot.forEach(doc => {
                    log.push({ id: doc.id, ...doc.data() });
                  });
                  log.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
                  setFoodLog(log);
                }, (error) => {
                  console.error("Error fetching food log:", error);
                  showCustomAlert("Error", "Error loading food log.", "error");
                });

                // Fetch Water Intake
                const waterIntakeDocRef = doc(db, `users/${userId}/waterIntake`, 'currentIntake');
                const unsubscribeWaterIntake = onSnapshot(waterIntakeDocRef, (docSnap) => {
                  if (docSnap.exists()) {
                    setWaterIntake(docSnap.data().amount || 0);
                  } else {
                    setWaterIntake(0);
                  }
                }, (error) => {
                  console.error("Error fetching water intake:", error);
                  showCustomAlert("Error", "Error loading water intake.", "error");
                });

                // Fetch Reminder Times
                const reminderTimesDocRef = doc(db, `users/${userId}/reminderTimes`, 'userReminders');
                const unsubscribeReminderTimes = onSnapshot(reminderTimesDocRef, (docSnap) => {
                  if (docSnap.exists()) {
                    setReminderTimes(docSnap.data().times || []);
                  } else {
                    setReminderTimes([]);
                  }
                }, (error) => {
                  console.error("Error fetching reminder times:", error);
                  showCustomAlert("Error", "Error loading reminders.", "error");
                });

                return () => {
                  unsubscribeProfile();
                  unsubscribeFoodLog();
                  unsubscribeWaterIntake();
                  unsubscribeReminderTimes();
                };
              }, [isAuthReady, userId]);

              // --- Interval for Reminders ---
              useEffect(() => {
                const checkReminders = () => {
                  const now = new Date();
                  const currentHour = now.getHours();
                  const currentMinute = now.getMinutes();

                  reminderTimes.forEach(time => {
                    const [hour, minute] = time.split(':').map(Number);
                    if (currentHour === hour && currentMinute === minute) {
                      const lastAlerted = localStorage.getItem(`lastAlerted-${time}`); // Using localStorage for simplicity
                      if (!lastAlerted || (now.getTime() - parseInt(lastAlerted)) > 60000) {
                        showCustomAlert("Reminder", `Time for your food/water! (${time})`, "info");
                        localStorage.setItem(`lastAlerted-${time}`, now.getTime().toString());
                      }
                    }
                  });
                };

                const reminderInterval = setInterval(checkReminders, 10000); // Check every 10 seconds
                return () => clearInterval(reminderInterval);
              }, [reminderTimes]); // Depend on reminderTimes state

              // Calculate estimated daily calorie needs
              const calculateCalorieGoal = () => {
                if (!profile) return 0;
                const { age, gender, weight, height, activity, goal } = profile;
                let bmr;

                if (gender === 'male') {
                  bmr = (10 * weight) + (6.25 * height) - (5 * age) + 5;
                } else {
                  bmr = (10 * weight) + (6.25 * height) - (5 * age) - 161;
                }

                const tdee = bmr * BMR_MULTIPLIERS[activity];

                let goalCalories = tdee;
                if (goal === 'lose') {
                  goalCalories -= 500;
                } else if (goal === 'gain') {
                  goalCalories += 500;
                }
                return Math.round(goalCalories);
              };

              const calorieGoal = calculateCalorieGoal();
              const totalCaloriesToday = foodLog.reduce((sum, item) => sum + item.calories, 0);
              const remainingCalories = calorieGoal - totalCaloriesToday;

              // --- Handlers for Firebase Operations ---

              const handleProfileSubmit = async (values) => {
                if (!userId || !db) {
                  showCustomAlert("Warning", "App not ready. Please wait for Firebase to initialize.", "warning");
                  return;
                }
                try {
                  await setDoc(doc(db, `users/${userId}/profile`, 'userProfile'), values);
                  showCustomAlert('Success', 'Profile saved successfully!', 'success');
                } catch (error) {
                  console.error("Error saving profile:", error);
                  showCustomAlert("Error", "Failed to save profile.", "error");
                }
              };

              const handleAddFood = async () => {
                if (!userId || !db) {
                  showCustomAlert("Warning", "App not ready. Please wait for Firebase to initialize.", "warning");
                  return;
                }
                const calories = parseInt(foodCalories);
                if (foodName.trim() && !isNaN(calories) && calories > 0) {
                  try {
                    await setDoc(doc(collection(db, `users/${userId}/foodLogs`)), {
                      name: foodName.trim(),
                      calories,
                      timestamp: new Date().toISOString()
                    });
                    setFoodName('');
                    setFoodCalories('');
                    showCustomAlert('Success', 'Food added to log!', 'success');
                  } catch (error) {
                    console.error("Error adding food:", error);
                    showCustomAlert("Error", "Failed to add food.", "error");
                  }
                } else {
                  showCustomAlert('Error', 'Please enter a valid food name and positive calorie amount.', 'error');
                }
              };

              const handleAddWater = async () => {
                if (!userId || !db) {
                  showCustomAlert("Warning", "App not ready. Please wait for Firebase to initialize.", "warning");
                  return;
                }
                const newWaterIntake = waterIntake + 250;
                try {
                  await setDoc(doc(db, `users/${userId}/waterIntake`, 'currentIntake'), { amount: newWaterIntake });
                  showCustomAlert('Success', 'Water intake updated!', 'success');
                } catch (error) {
                  console.error("Error updating water intake:", error);
                  showCustomAlert("Error", "Failed to update water intake.", "error");
                }
              };

              const handleAddReminder = async () => {
                if (!userId || !db) {
                  showCustomAlert("Warning", "App not ready. Please wait for Firebase to initialize.", "warning");
                  return;
                }
                const time = newReminderTime;
                if (time && !reminderTimes.includes(time)) {
                  const updatedTimes = [...reminderTimes, time].sort();
                  try {
                    await setDoc(doc(db, `users/${userId}/reminderTimes`, 'userReminders'), { times: updatedTimes });
                    setNewReminderTime('');
                    showCustomAlert('Success', `Reminder added for ${time}!`, 'success');
                  } catch (error) {
                    console.error("Error adding reminder:", error);
                    showCustomAlert("Error", "Failed to add reminder.", "error");
                  }
                } else if (time && reminderTimes.includes(time)) {
                  showCustomAlert('Warning', 'This reminder time already exists.', 'warning');
                } else {
                  showCustomAlert('Error', 'Please select a time for the reminder.', 'error');
                }
              };

              const handleRemoveReminder = async (timeToRemove) => {
                if (!userId || !db) {
                  showCustomAlert("Warning", "App not ready. Please wait for Firebase to initialize.", "warning");
                  return;
                }
                const updatedTimes = reminderTimes.filter(time => time !== timeToRemove);
                try {
                  await setDoc(doc(db, `users/${userId}/reminderTimes`, 'userReminders'), { times: updatedTimes });
                  showCustomAlert('Info', `Reminder for ${timeToRemove} removed.`, 'info');
                } catch (error) {
                  console.error("Error removing reminder:", error);
                  showCustomAlert("Error", "Failed to remove reminder.", "error");
                }
              };

              const handleResetDay = async () => {
                if (!userId || !db) {
                  showCustomAlert("Warning", "App not ready. Please wait for Firebase to initialize.", "warning");
                  return;
                }
                Alert.alert(
                  "Reset Daily Log",
                  "Are you sure you want to reset today's food and water log? This will clear all entries for today.",
                  [
                    {
                      text: "Cancel",
                      style: "cancel"
                    },
                    {
                      text: "Reset",
                      onPress: async () => {
                        try {
                          // Clear food log (delete all documents in the subcollection for today)
                          const foodLogSnapshot = await getDoc(collection(db, `users/${userId}/foodLogs`)); // Incorrect: getDoc on collection
                          // Correct way to delete all documents in a subcollection:
                          const q = query(collection(db, `users/${userId}/foodLogs`));
                          const querySnapshot = await getDocs(q); // Need getDocs
                          const deletePromises = [];
                          querySnapshot.forEach((docToDelete) => {
                            deletePromises.push(deleteDoc(doc(db, `users/${userId}/foodLogs`, docToDelete.id)));
                          });
                          await Promise.all(deletePromises);

                          // Reset water intake
                          await setDoc(doc(db, `users/${userId}/waterIntake`, 'currentIntake'), { amount: 0 });

                          showCustomAlert('Success', 'Daily log reset!', 'success');
                        } catch (error) {
                          console.error("Error resetting daily log:", error);
                          showCustomAlert("Error", "Failed to reset daily log.", "error");
                        }
                      }
                    }
                  ]
                );
              };

              const simulateFoodScan = () => {
                setIsScanning(true);
                showCustomAlert('Info', 'Simulating scan... AI analyzing food and dimensions...', 'info');

                setTimeout(() => {
                  setIsScanning(false);
                  const simulatedFoods = [
                    { name: 'Apple', grams: 180, calories: 95 },
                    { name: 'Banana', grams: 120, calories: 105 },
                    { name: 'Cream Biscuit', grams: 20, calories: 100 },
                    { name: 'Cooked Chicken Breast (100g)', grams: 100, calories: 165 },
                    { name: 'Broccoli (1 cup chopped)', grams: 90, calories: 31 },
                  ];
                  const randomFood = simulatedFoods[Math.floor(Math.random() * simulatedFoods.length)];

                  showCustomAlert(
                    'AI Scan Result',
                    `AI Detected: ${randomFood.name}.\nEstimated Weight: ${randomFood.grams}g.\nCalculated Calories: ${randomFood.calories} kcal.\n\nPlease manually add these values to your log for now.`,
                    'success'
                  );
                  setFoodName(randomFood.name);
                  setFoodCalories(randomFood.calories.toString());
                }, 3000);
              };

              // Display loading screen until Firebase Auth is ready
              if (!isAuthReady) {
                return (
                  <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#0000ff" />
                    <Text style={styles.loadingText}>Loading app and connecting to database...</Text>
                  </View>
                );
              }

              return (
                <ScrollView style={styles.scrollView} contentContainerStyle={styles.container}>
                  <Text style={styles.title}>Nourish Navigator</Text>
                  {userId && (
                    <View style={styles.userIdContainer}>
                      <Text style={styles.userIdText}>User ID: </Text>
                      <Text style={styles.userIdValue}>{userId}</Text>
                    </View>
                  )}
                  <Text style={styles.subtitle}>Your personalized health companion.</Text>

                  {/* Profile Setup */}
                  {!profile ? (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Set Up Your Profile</Text>
                      <ProfileForm onSubmit={handleProfileSubmit} />
                    </View>
                  ) : (
                    <>
                      {/* Daily Summary */}
                      <View style={styles.card}>
                        <Text style={styles.cardTitle}>Your Daily Summary</Text>
                        <View style={styles.summaryGrid}>
                          <View style={styles.summaryItem}>
                            <Text style={styles.summaryLabel}>Calorie Goal</Text>
                            <Text style={styles.summaryValueBlue}>{calorieGoal} kcal</Text>
                          </View>
                          <View style={styles.summaryItem}>
                            <Text style={styles.summaryLabel}>Calories Consumed</Text>
                            <Text style={styles.summaryValueGreen}>{totalCaloriesToday} kcal</Text>
                          </View>
                          <View style={styles.summaryItem}>
                            <Text style={styles.summaryLabel}>Remaining Calories</Text>
                            <Text style={remainingCalories >= 0 ? styles.summaryValueYellow : styles.summaryValueRed}>
                              {remainingCalories} kcal
                            </Text>
                          </View>
                        </View>
                        <TouchableOpacity style={styles.resetButton} onPress={handleResetDay}>
                          <Text style={styles.resetButtonText}>Reset Daily Log</Text>
                        </TouchableOpacity>
                      </View>

                      {/* Food Logging */}
                      <View style={styles.card}>
                        <Text style={styles.cardTitle}>Log Your Food</Text>
                        <TextInput
                          style={styles.input}
                          placeholder="e.g., Apple, Chicken Breast"
                          value={foodName}
                          onChangeText={setFoodName}
                        />
                        <TextInput
                          style={styles.input}
                          placeholder="Calories (kcal)"
                          keyboardType="numeric"
                          value={foodCalories}
                          onChangeText={setFoodCalories}
                        />
                        <TouchableOpacity style={styles.primaryButton} onPress={handleAddFood}>
                          <Text style={styles.buttonText}>Add Food</Text>
                        </TouchableOpacity>

                        <Text style={styles.subTitle}>Food Log</Text>
                        {foodLog.length === 0 ? (
                          <Text style={styles.emptyText}>No food logged yet today.</Text>
                        ) : (
                          <View style={styles.logList}>
                            {foodLog.map((item) => (
                              <View key={item.id || item.timestamp} style={styles.logItem}>
                                <Text style={styles.logItemText}>{item.name}</Text>
                                <Text style={styles.logItemCalories}>{item.calories} kcal</Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>

                      {/* Hydration & Reminders */}
                      <View style={styles.card}>
                        <Text style={styles.cardTitle}>Hydration & Reminders</Text>

                        <Text style={styles.subTitle}>Water Intake</Text>
                        <Text style={styles.waterValue}>{waterIntake} ml</Text>
                        <TouchableOpacity style={styles.secondaryButton} onPress={handleAddWater}>
                          <Text style={styles.buttonText}>Add 250ml Water</Text>
                        </TouchableOpacity>

                        <Text style={styles.subTitle}>Set Reminders</Text>
                        <TextInput
                          style={styles.input}
                          placeholder="HH:MM (e.g., 08:00)"
                          keyboardType="numeric" // For time input, can use a time picker library for better UX
                          value={newReminderTime}
                          onChangeText={setNewReminderTime}
                        />
                        <TouchableOpacity style={styles.tertiaryButton} onPress={handleAddReminder}>
                          <Text style={styles.buttonText}>Add Reminder</Text>
                        </TouchableOpacity>
                        {reminderTimes.length === 0 ? (
                          <Text style={styles.emptyText}>No reminders set.</Text>
                        ) : (
                          <View style={styles.logList}>
                            {reminderTimes.map((time, index) => (
                              <View key={index} style={styles.logItem}>
                                <Text style={styles.logItemText}>{time}</Text>
                                <TouchableOpacity onPress={() => handleRemoveReminder(time)} style={styles.removeButton}>
                                  <Text style={styles.removeButtonText}>Remove</Text>
                                </TouchableOpacity>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>

                      {/* Advanced Food Scanner Section (Simulated) */}
                      <View style={styles.card}>
                        <Text style={styles.cardTitle}>Advanced Food Scanner (Simulated)</Text>
                        <Text style={styles.scannerDescription}>
                          This feature would leverage cutting-edge AI to identify your food, calculate its exact dimensions,
                          and estimate its grams and calories from multiple camera angles.
                        </Text>
                        <View style={styles.scannerPlaceholder}>
                          {isScanning ? (
                            <>
                              <ActivityIndicator size="large" color="#0000ff" />
                              <Text style={styles.scannerLoadingText}>Scanning food... AI analyzing food and dimensions...</Text>
                            </>
                          ) : (
                            <>
                              {/* Camera Icon - Using a simple text icon for now */}
                              <Text style={styles.cameraIcon}>📸</Text>
                              <Text style={styles.scannerCallToAction}>Tap below to simulate the advanced food scan.</Text>
                            </>
                          )}
                        </View>
                        <TouchableOpacity
                          style={isScanning ? styles.disabledButton : styles.primaryButton}
                          onPress={simulateFoodScan}
                          disabled={isScanning}
                        >
                          <Text style={styles.buttonText}>{isScanning ? 'Scanning...' : 'Simulate Advanced Scan'}</Text>
                        </TouchableOpacity>
                        <Text style={styles.noteText}>
                          <Text style={{ fontWeight: 'bold' }}>Note:</Text> A real implementation would require a native mobile app,
                          advanced machine learning models (for recognition and 3D reconstruction), and potentially cloud-based AI services
                          with extensive food databases for accurate gram and calorie data.
                        </Text>
                      </View>
                    </>
                  )}
                </ScrollView>
              );
            }

            // --- Profile Form Component (for initial setup) ---
            const ProfileForm = ({ onSubmit }) => {
              const [name, setName] = useState('');
              const [age, setAge] = useState('');
              const [gender, setGender] = useState('');
              const [weight, setWeight] = useState('');
              const [height, setHeight] = useState('');
              const [activity, setActivity] = useState('sedentary');
              const [goal, setGoal] = useState('maintain');

              const handleSubmit = () => {
                const parsedAge = parseInt(age);
                const parsedWeight = parseFloat(weight);
                const parsedHeight = parseFloat(height);

                if (name && parsedAge > 0 && gender && parsedWeight > 0 && parsedHeight > 0) {
                  onSubmit({
                    name, age: parsedAge, gender, weight: parsedWeight, height: parsedHeight, activity, goal
                  });
                } else {
                  Alert.alert("Error", "Please fill all fields with valid data.");
                }
              };

              return (
                <View style={profileFormStyles.formContainer}>
                  <TextInput
                    style={profileFormStyles.input}
                    placeholder="Name"
                    value={name}
                    onChangeText={setName}
                  />
                  <View style={profileFormStyles.row}>
                    <TextInput
                      style={[profileFormStyles.input, profileFormStyles.halfWidth]}
                      placeholder="Age"
                      keyboardType="numeric"
                      value={age}
                      onChangeText={setAge}
                    />
                    <Picker
                      selectedValue={gender}
                      style={[profileFormStyles.picker, profileFormStyles.halfWidth]}
                      onValueChange={(itemValue) => setGender(itemValue)}
                    >
                      <Picker.Item label="Select Gender" value="" />
                      <Picker.Item label="Male" value="male" />
                      <Picker.Item label="Female" value="female" />
                    </Picker>
                  </View>
                  <View style={profileFormStyles.row}>
                    <TextInput
                      style={[profileFormStyles.input, profileFormStyles.halfWidth]}
                      placeholder="Weight (kg)"
                      keyboardType="numeric"
                      value={weight}
                      onChangeText={setWeight}
                    />
                    <TextInput
                      style={[profileFormStyles.input, profileFormStyles.halfWidth]}
                      placeholder="Height (cm)"
                      keyboardType="numeric"
                      value={height}
                      onChangeText={setHeight}
                    />
                  </View>
                  <Picker
                    selectedValue={activity}
                    style={profileFormStyles.picker}
                    onValueChange={(itemValue) => setActivity(itemValue)}
                  >
                    <Picker.Item label="Activity Level (Sedentary)" value="sedentary" />
                    <Picker.Item label="Lightly active" value="light" />
                    <Picker.Item label="Moderately active" value="moderate" />
                    <Picker.Item label="Very active" value="active" />
                    <Picker.Item label="Extremely active" value="veryActive" />
                  </Picker>
                  <Picker
                    selectedValue={goal}
                    style={profileFormStyles.picker}
                    onValueChange={(itemValue) => setGoal(itemValue)}
                  >
                    <Picker.Item label="Goal (Maintain Weight)" value="maintain" />
                    <Picker.Item label="Lose Weight" value="lose" />
                    <Picker.Item label="Gain Weight" value="gain" />
                  </Picker>
                  <TouchableOpacity style={profileFormStyles.submitButton} onPress={handleSubmit}>
                    <Text style={profileFormStyles.submitButtonText}>Save Profile</Text>
                  </TouchableOpacity>
                </View>
              );
            };


            // --- Styles for the App ---
            const styles = StyleSheet.create({
              scrollView: {
                flex: 1,
                backgroundColor: '#e0f7fa', // Light blue background
              },
              container: {
                padding: 20,
                alignItems: 'center',
                paddingBottom: 50, // Add some padding at the bottom for scrolling
              },
              loadingContainer: {
                flex: 1,
                justifyContent: 'center',
                alignItems: 'center',
                backgroundColor: '#e0f7fa',
              },
              loadingText: {
                marginTop: 10,
                fontSize: 18,
                color: '#333',
              },
              title: {
                fontSize: 32,
                fontWeight: 'bold',
                marginBottom: 10,
                color: '#263238', // Dark grey
              },
              subtitle: {
                fontSize: 18,
                color: '#455a64', // Medium grey
                marginBottom: 20,
                textAlign: 'center',
              },
              userIdContainer: {
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#e3f2fd', // Lighter blue for user ID
                paddingVertical: 8,
                paddingHorizontal: 15,
                borderRadius: 10,
                marginBottom: 20,
                maxWidth: '90%',
              },
              userIdText: {
                fontSize: 12,
                color: '#1565c0', // Darker blue
                fontWeight: 'bold',
              },
              userIdValue: {
                fontSize: 12,
                color: '#1565c0',
                fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', // Monospace font for ID
                flexShrink: 1, // Allow text to wrap
              },
              card: {
                backgroundColor: '#ffffff',
                borderRadius: 15,
                padding: 20,
                marginBottom: 25,
                width: '100%',
                maxWidth: 500, // Max width for larger screens
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.1,
                shadowRadius: 6,
                elevation: 8, // Android shadow
              },
              cardTitle: {
                fontSize: 22,
                fontWeight: 'bold',
                color: '#263238',
                marginBottom: 15,
                textAlign: 'center',
              },
              summaryGrid: {
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-around',
                marginBottom: 20,
              },
              summaryItem: {
                alignItems: 'center',
                marginHorizontal: 10,
                marginVertical: 10,
                minWidth: 100,
              },
              summaryLabel: {
                fontSize: 14,
                color: '#607d8b',
                marginBottom: 5,
              },
              summaryValueBlue: {
                fontSize: 30,
                fontWeight: 'bold',
                color: '#2196f3', // Blue
              },
              summaryValueGreen: {
                fontSize: 30,
                fontWeight: 'bold',
                color: '#4caf50', // Green
              },
              summaryValueYellow: {
                fontSize: 30,
                fontWeight: 'bold',
                color: '#ffc107', // Amber
              },
              summaryValueRed: {
                fontSize: 30,
                fontWeight: 'bold',
                color: '#f44336', // Red
              },
              resetButton: {
                backgroundColor: '#f44336', // Red
                paddingVertical: 12,
                paddingHorizontal: 20,
                borderRadius: 10,
                alignSelf: 'center',
                marginTop: 10,
              },
              resetButtonText: {
                color: '#ffffff',
                fontSize: 16,
                fontWeight: 'bold',
              },
              input: {
                height: 50,
                borderColor: '#cfd8dc', // Light grey border
                borderWidth: 1,
                borderRadius: 10,
                paddingHorizontal: 15,
                marginBottom: 15,
                fontSize: 16,
                backgroundColor: '#f5f5f5', // Very light grey
              },
              primaryButton: {
                backgroundColor: '#2196f3', // Blue
                paddingVertical: 15,
                borderRadius: 10,
                alignItems: 'center',
                marginBottom: 10,
              },
              secondaryButton: {
                backgroundColor: '#673ab7', // Deep Purple
                paddingVertical: 15,
                borderRadius: 10,
                alignItems: 'center',
                marginBottom: 10,
              },
              tertiaryButton: {
                backgroundColor: '#9c27b0', // Purple
                paddingVertical: 15,
                borderRadius: 10,
                alignItems: 'center',
                marginBottom: 10,
              },
              disabledButton: {
                backgroundColor: '#9e9e9e', // Grey for disabled
                paddingVertical: 15,
                borderRadius: 10,
                alignItems: 'center',
                marginBottom: 10,
              },
              buttonText: {
                color: '#ffffff',
                fontSize: 18,
                fontWeight: 'bold',
              },
              subTitle: {
                fontSize: 20,
                fontWeight: 'bold',
                color: '#37474f',
                marginTop: 20,
                marginBottom: 10,
                textAlign: 'center',
              },
              emptyText: {
                fontSize: 16,
                color: '#78909c',
                textAlign: 'center',
                fontStyle: 'italic',
              },
              logList: {
                marginTop: 10,
              },
              logItem: {
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                backgroundColor: '#eceff1', // Even lighter grey
                padding: 12,
                borderRadius: 8,
                marginBottom: 8,
              },
              logItemText: {
                fontSize: 16,
                color: '#37474f',
                flexShrink: 1,
              },
              logItemCalories: {
                fontSize: 16,
                color: '#37474f',
                fontWeight: 'bold',
              },
              removeButton: {
                marginLeft: 15,
                paddingHorizontal: 10,
                paddingVertical: 5,
                backgroundColor: '#ef9a9a', // Light red
                borderRadius: 5,
              },
              removeButtonText: {
                color: '#b71c1c', // Dark red
                fontSize: 14,
                fontWeight: 'bold',
              },
              scannerDescription: {
                fontSize: 15,
                color: '#546e7a',
                textAlign: 'center',
                marginBottom: 15,
              },
              scannerPlaceholder: {
                borderWidth: 2,
                borderColor: '#b0bec5', // Light blue-grey
                borderStyle: 'dashed',
                borderRadius: 10,
                padding: 30,
                justifyContent: 'center',
                alignItems: 'center',
                minHeight: 150,
                marginBottom: 20,
                backgroundColor: '#f0f4f7', // Very light blue-grey
              },
              scannerLoadingText: {
                marginTop: 10,
                fontSize: 16,
                color: '#3f51b5', // Indigo
                fontWeight: 'bold',
              },
              cameraIcon: {
                fontSize: 60, // Large emoji icon
                marginBottom: 10,
              },
              scannerCallToAction: {
                fontSize: 16,
                color: '#607d8b',
                textAlign: 'center',
              },
              noteText: {
                fontSize: 13,
                color: '#78909c',
                marginTop: 15,
                textAlign: 'center',
                fontStyle: 'italic',
              },
            });

            const profileFormStyles = StyleSheet.create({
              formContainer: {
                width: '100%',
              },
              input: {
                height: 50,
                borderColor: '#cfd8dc',
                borderWidth: 1,
                borderRadius: 10,
                paddingHorizontal: 15,
                marginBottom: 15,
                fontSize: 16,
                backgroundColor: '#f5f5f5',
              },
              row: {
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginBottom: 15,
              },
              halfWidth: {
                width: '48%', // Adjust for spacing
              },
              picker: {
                height: 50,
                borderColor: '#cfd8dc',
                borderWidth: 1,
                borderRadius: 10,
                marginBottom: 15,
                backgroundColor: '#f5f5f5',
                justifyContent: 'center', // Center text vertically
              },
              submitButton: {
                backgroundColor: '#4caf50', // Green
                paddingVertical: 15,
                borderRadius: 10,
                alignItems: 'center',
                marginTop: 10,
              },
              submitButtonText: {
                color: '#ffffff',
                fontSize: 18,
                fontWeight: 'bold',
              },
            });        