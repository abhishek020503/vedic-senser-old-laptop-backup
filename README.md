File Structure: 

src/
├── components/
│   ├── common/
│   ├── barcode/
│   └── reading/
├── screens/
├── services/
│   ├── bluetooth/
│   ├── data/
│   ├── api/
│   └── storage/
├── store/
│   ├── slices/
│   └── middleware/
├── types/
├── utils/
├── hooks/
└── workers/



## Commands List

Here are some common commands used in the project:

| Command                                         | Description                                       |
|-------------------------------------------------|---------------------------------------------------|
| `npm install`                                   | Install all dependencies listed in `package.json`|
| `npm start`                                     | Start the development server                     |
| `npm run build`                                 | Build the application for production             |
| `npm test`                                      | Run all tests                                    |
| `npm run lint`                                  | Run linting checks                                |
| `npm run clean`                                 | Remove build artifacts and other temporary files |
| `cd android & ./gradlew assembleRelease`        | To make a release build |