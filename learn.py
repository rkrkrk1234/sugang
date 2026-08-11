import os
import cv2
import numpy as np
import tensorflow as tf
from tensorflow.keras import layers, models, backend as K, callbacks, optimizers
from sklearn.model_selection import train_test_split

# ==============================================================================
# 1. 설정 (New VOCAB 적용)
# ==============================================================================
DATA_DIR = "captcha_dataset" 
IMG_WIDTH = 128
IMG_HEIGHT = 32
BATCH_SIZE = 16  
EPOCHS = 200     
LEARNING_RATE = 1e-3 

# 1과 I를 제외한 34자
VOCAB = "023456789ABCDEFGHJKLMNOPQRSTUVWXYZ"

print(f"ℹ️ 설정된 VOCAB 길이: {len(VOCAB)}개")

# ==============================================================================
# 2. 데이터 로드 (수정됨: 리스트 반환)
# ==============================================================================
def load_all_data_to_memory(data_dir):
    images = []
    labels = []  # 여기엔 길이가 제각각인 리스트들이 담깁니다.
    
    print(f"📂 '{data_dir}' 폴더에서 데이터 로딩 중...")
    if not os.path.exists(data_dir):
        print(f"❌ 폴더가 없습니다: {data_dir}")
        return np.array([]), []

    file_list = os.listdir(data_dir)
    count = 0
    char_to_int = {c: i for i, c in enumerate(VOCAB)}
    
    save_check = False 
    
    for filename in file_list:
        if not filename.endswith(".png"): continue
        
        name_no_ext = os.path.splitext(filename)[0]
        raw_label = name_no_ext.split('_')[0]
        # VOCAB에 있는 글자만 남김 (이 과정에서 길이가 짧아질 수 있음)
        label_str = "".join([c for c in raw_label if c in VOCAB])
        
        # 너무 짧은 거(0글자)는 제외
        if len(label_str) < 1: continue

        file_path = os.path.join(data_dir, filename)
        try:
            img_array = np.fromfile(file_path, np.uint8)
            img = cv2.imdecode(img_array, cv2.IMREAD_GRAYSCALE)
            if img is None: continue
            
            if not save_check:
                cv2.imwrite("check_input.png", img)
                print(f"📸 [점검] 첫 번째 이미지를 'check_input.png'로 저장했습니다. 라벨: {label_str}")
                save_check = True

            clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8,8))
            img = clahe.apply(img)
            img = cv2.resize(img, (IMG_WIDTH, IMG_HEIGHT))
            img = img.astype(np.float32) / 255.0
            img = np.expand_dims(img, axis=-1)
            
            label_indices = [char_to_int[c] for c in label_str]
            
            images.append(img)
            labels.append(label_indices) # 리스트 형태로 추가
            count += 1
            
        except Exception:
            continue

    print(f"✅ 총 {count}장의 유효한 데이터를 로드했습니다.")
    # [수정] labels는 길이가 다를 수 있으므로 np.array로 변환하지 않고 리스트 그대로 반환
    return np.array(images), labels

X_data, y_data_list = load_all_data_to_memory(DATA_DIR)

if len(X_data) < 10: 
    print("❌ 데이터가 너무 적습니다.")
    exit()

# [수정] 여기서 길이를 맞춰줍니다 (Padding)
# 길이가 짧은 애들은 뒤에 -1을 채워서 길이를 똑같이 맞춤
y_data = tf.keras.utils.pad_sequences(y_data_list, padding='post', value=-1)

# 검증 데이터 5% 분리
X_train, X_val, y_train, y_val = train_test_split(X_data, y_data, test_size=0.05, random_state=42)

# ==============================================================================
# 3. 모델 설계 (경량화 버전)
# ==============================================================================
class CTCLayer(layers.Layer):
    def __init__(self, name=None, **kwargs):
        super().__init__(name=name, **kwargs)
        self.loss_fn = K.ctc_batch_cost

    def call(self, y_true, y_pred):
        batch_len = tf.cast(tf.shape(y_true)[0], dtype="int64")
        input_length = tf.cast(tf.shape(y_pred)[1], dtype="int64")
        
        # 실제 라벨 길이 계산 (-1은 패딩이므로 제외하고 카운트)
        label_length = tf.reduce_sum(tf.cast(tf.not_equal(y_true, -1), dtype="int64"), axis=1)
        label_length = tf.expand_dims(label_length, -1)

        input_length = input_length * tf.ones(shape=(batch_len, 1), dtype="int64")
        
        loss = self.loss_fn(y_true, y_pred, input_length, label_length)
        self.add_loss(loss)
        return y_pred

def build_model():
    input_img = layers.Input(shape=(IMG_HEIGHT, IMG_WIDTH, 1), name="image")
    labels = layers.Input(name="label", shape=(None,), dtype="int32")

    x = layers.Conv2D(32, (3, 3), activation="relu", padding="same")(input_img)
    x = layers.MaxPooling2D((2, 2))(x)
    
    x = layers.Conv2D(64, (3, 3), activation="relu", padding="same")(x)
    x = layers.MaxPooling2D((2, 2))(x)
    
    x = layers.Permute((2, 1, 3))(x) 
    target_shape = ((IMG_WIDTH // 4), (IMG_HEIGHT // 4) * 64) 
    x = layers.Reshape(target_shape=target_shape)(x)
    
    x = layers.Dense(64, activation="relu")(x)
    x = layers.Dropout(0.2)(x)

    x = layers.Bidirectional(layers.LSTM(128, return_sequences=True, dropout=0.25))(x)

    x = layers.Dense(len(VOCAB) + 1, activation="softmax")(x)

    output = CTCLayer(name="ctc_loss")(labels, x)

    model = models.Model(inputs=[input_img, labels], outputs=output)
    prediction_model = models.Model(inputs=input_img, outputs=x)
    
    return model, prediction_model

model, prediction_model = build_model()
model.compile(optimizer=optimizers.Adam(learning_rate=LEARNING_RATE))
model.summary()

# ==============================================================================
# 4. 학습 및 콜백
# ==============================================================================
class AccuracyCallback(callbacks.Callback):
    def __init__(self, prediction_model, X_val, y_val):
        self.prediction_model = prediction_model
        self.X_val = X_val
        self.y_val = y_val

    def on_epoch_end(self, epoch, logs=None):
        if (epoch + 1) % 10 != 0: return 
        
        preds = self.prediction_model.predict(self.X_val, verbose=0)
        input_len = np.ones(preds.shape[0]) * preds.shape[1]
        results = K.ctc_decode(preds, input_length=input_len, greedy=True)[0][0]
        
        correct = 0
        total = len(self.X_val)
        
        print("\n🔎 [예측 결과 샘플]")
        for i, res in enumerate(results):
            res = res.numpy()
            res = res[res != -1]
            
            true_lbl = self.y_val[i]
            true_lbl = true_lbl[true_lbl != -1]
            
            pred_str = "".join([VOCAB[idx] for idx in res if idx < len(VOCAB)])
            true_str = "".join([VOCAB[idx] for idx in true_lbl])
            
            if i < 3: 
                print(f"   정답: {true_str} | 예측: {pred_str}")

            if np.array_equal(res, true_lbl):
                correct += 1
        
        print(f" >> [검증] Accuracy: {correct/total*100:.2f}% ({correct}/{total})")

checkpoint = callbacks.ModelCheckpoint(
    'new_captcha_model.keras', 
    monitor='loss',
    save_best_only=True, 
    verbose=1
)

print("🚀 경량화 모델 학습 시작! (200 Epoch)")
model.fit(
    x=[X_train, y_train],
    y=np.zeros(len(y_train)), 
    validation_data=([X_val, y_val], np.zeros(len(y_val))),
    epochs=EPOCHS,
    batch_size=BATCH_SIZE,
    callbacks=[checkpoint, AccuracyCallback(prediction_model, X_val, y_val)]
)

print("✅ 학습 완료! 'new_captcha_model.keras' 저장됨.")